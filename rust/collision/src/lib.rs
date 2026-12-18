//! Ordered, one-sided separation. The spatial index is frozen for a tick;
//! positions remain live, including any wall correction made by the host.
use std::cell::RefCell;

const MAX_BODIES: usize = 4096;
const MAX_CELLS: usize = 65536;
const MAX_AXIS: usize = 1024;
const LARGE_RADIUS: f64 = 29.0;
const BOSS: u32 = 1;
const T3: u32 = 2;
const DEAD: u32 = 4;

// ABI v1: three little-endian f64s and one u32 flag word, padded to 32 bytes.
#[repr(C)]
#[derive(Clone, Copy, Default)]
struct Body {
    x: f64,
    y: f64,
    radius: f64,
    flags: u32,
    reserved: u32,
}

const EMPTY: Body = Body {
    x: 0.,
    y: 0.,
    radius: 0.,
    flags: 0,
    reserved: 0,
};

impl Body {
    #[inline(always)]
    fn push_apart(&mut self, other: &Body) {
        let dx = self.x - other.x;
        let dy = self.y - other.y;
        let radius = (self.radius + other.radius) * 0.8;
        let distance2 = dx * dx + dy * dy;
        if distance2 > 0.0 && distance2 < radius * radius {
            // Do not reassociate: replays rely on the JS double-precision order.
            let distance = distance2.sqrt();
            let bias = if other.flags & BOSS != 0 && self.flags & BOSS == 0 {
                1.6
            } else {
                1.0
            };
            let force = (radius - distance) / distance * 0.5 * bias;
            self.x += dx * force * 0.5;
            self.y += dy * force * 0.5;
        }
    }
}

struct Grid {
    // The extra slot is for summons appended after the grid was built.
    bodies: [Body; MAX_BODIES + 1],
    cell: [usize; MAX_BODIES],
    order: [usize; MAX_BODIES],
    large: [usize; MAX_BODIES],
    starts: [usize; MAX_CELLS + 1],
    large_count: usize,
    count: usize,
    left: f64,
    top: f64,
    size: f64,
    width: usize,
    height: usize,
}

impl Grid {
    const fn new() -> Self {
        Self {
            bodies: [EMPTY; MAX_BODIES + 1],
            cell: [0; MAX_BODIES],
            order: [0; MAX_BODIES],
            large: [0; MAX_BODIES],
            starts: [0; MAX_CELLS + 1],
            large_count: 0,
            count: 0,
            left: 0.,
            top: 0.,
            size: 0.,
            width: 0,
            height: 0,
        }
    }

    fn build(&mut self, count: usize) -> Option<()> {
        if count > MAX_BODIES {
            return None;
        }
        self.count = count;
        self.large_count = 0;
        self.width = 0;
        self.height = 0;
        self.left = f64::INFINITY;
        self.top = f64::INFINITY;
        let mut right = f64::NEG_INFINITY;
        let mut bottom = f64::NEG_INFINITY;
        let mut max_radius = 0.0_f64;
        for (i, body) in self.bodies.get(..count)?.iter().enumerate() {
            if body.flags & DEAD != 0 {
                continue;
            }
            if body.radius > LARGE_RADIUS {
                *self.large.get_mut(self.large_count)? = i;
                self.large_count += 1;
                continue;
            }
            self.left = self.left.min(body.x);
            self.top = self.top.min(body.y);
            right = right.max(body.x);
            bottom = bottom.max(body.y);
            max_radius = max_radius.max(body.radius);
        }
        if self.left == f64::INFINITY {
            return Some(());
        }
        self.size = 32.0_f64.max((max_radius * 1.6).ceil());
        let axis = |span: f64| ((span / self.size).floor() + 1.).min(MAX_AXIS as f64) as usize;
        self.width = axis(right - self.left);
        self.height = axis(bottom - self.top);
        let cells = self.width * self.height;
        if cells == 0 || cells > MAX_CELLS {
            return None;
        }
        let starts = self.starts.get_mut(..=cells)?;
        starts.fill(0);
        for (i, body) in self.bodies.get(..count)?.iter().enumerate() {
            if body.flags & DEAD != 0 || body.radius > LARGE_RADIUS {
                *self.cell.get_mut(i)? = usize::MAX;
                continue;
            }
            let x = (((body.x - self.left) / self.size) as usize).min(self.width - 1);
            let y = (((body.y - self.top) / self.size) as usize).min(self.height - 1);
            let cell = x + y * self.width;
            *self.cell.get_mut(i)? = cell;
            *starts.get_mut(cell)? += 1;
        }
        let mut sum = 0;
        for end in starts.iter_mut() {
            sum += *end;
            *end = sum;
        }
        // Stable counting sort: encounter order matters when many bodies overlap.
        for (i, &cell) in self.cell.get(..count)?.iter().enumerate().rev() {
            if cell != usize::MAX {
                let cursor = starts.get_mut(cell)?;
                *cursor -= 1;
                *self.order.get_mut(*cursor)? = i;
            }
        }
        Some(())
    }

    fn separate(&mut self, index: usize) -> Option<()> {
        if index > self.count {
            return None;
        }
        let mut target = *self.bodies.get(index)?;
        if target.flags & T3 != 0 {
            return Some(());
        }
        if self.width > 0 {
            let span = if target.radius <= LARGE_RADIUS {
                1
            } else {
                ((target.radius + LARGE_RADIUS) * 0.8 / self.size).ceil() as i32
            };
            let col = ((target.x - self.left) / self.size).floor() as i32;
            let row = ((target.y - self.top) / self.size).floor() as i32;
            let x0 = col.saturating_sub(span).max(0) as usize;
            let x1 = col.saturating_add(span).min(self.width as i32 - 1);
            let y0 = row.saturating_sub(span).max(0);
            let y1 = row.saturating_add(span).min(self.height as i32 - 1);
            // Adjacent cells of a row are already contiguous in order[].
            if x1 >= 0 && x0 <= x1 as usize {
                for y in y0..=y1 {
                    let start = y as usize * self.width;
                    let first = *self.starts.get(start + x0)?;
                    let end = *self.starts.get(start + x1 as usize + 1)?;
                    for &i in self.order.get(first..end)? {
                        if i != index {
                            target.push_apart(self.bodies.get(i)?);
                        }
                    }
                }
            }
        }
        for &i in self.large.get(..self.large_count)? {
            if i != index && self.bodies.get(i)?.flags & DEAD == 0 {
                target.push_apart(self.bodies.get(i)?);
            }
        }
        *self.bodies.get_mut(index)? = target;
        Some(())
    }
}

// One instance per world. No imports, allocation or growth during a tick.
thread_local! {
    static GRID: RefCell<Grid> = const { RefCell::new(Grid::new()) };
}

#[no_mangle]
pub extern "C" fn collision_abi() -> u32 {
    1
}

#[no_mangle]
pub extern "C" fn capacity() -> usize {
    MAX_BODIES
}

// Propagate an invalid index or borrow failure to the JS fallback. Avoid
// linking formatting and panic support into the standalone WASM module.
fn access<T>(work: impl FnOnce(&mut Grid) -> Option<T>) -> Option<T> {
    GRID.try_with(|cell| {
        let mut grid = cell.try_borrow_mut().ok()?;
        work(&mut grid)
    })
    .ok()
    .flatten()
}

#[no_mangle]
pub extern "C" fn bodies() -> *mut u8 {
    access(|grid| Some(grid.bodies.as_mut_ptr().cast())).unwrap_or_default()
}

#[no_mangle]
pub extern "C" fn build(count: usize) -> bool {
    access(|grid| grid.build(count)).is_some()
}

#[no_mangle]
pub extern "C" fn separate(index: usize) -> bool {
    access(|grid| grid.separate(index)).is_some()
}

#[cfg(test)]
mod tests {
    use super::*;
    fn body(x: f64, radius: f64, flags: u32) -> Body {
        Body {
            x,
            radius,
            flags,
            ..EMPTY
        }
    }

    #[test]
    fn layout_and_bounds() {
        assert_eq!(std::mem::size_of::<Body>(), 32);
        assert_eq!(std::mem::offset_of!(Body, flags), 24);
        let mut grid = Grid::new();
        assert!(grid.build(MAX_BODIES + 1).is_none());
        grid.bodies[1] = Body {
            x: 100000.,
            y: 100000.,
            ..EMPTY
        };
        assert!(grid.build(2).is_none());
        grid.build(0).unwrap();
    }

    #[test]
    fn order_and_boss_bias() {
        let mut grid = Grid::new();
        grid.bodies[0] = body(0., 10., 0);
        grid.bodies[1] = body(8., 10., BOSS);
        grid.bodies[2] = body(-8., 10., DEAD);
        grid.build(3).unwrap();
        assert_eq!(&grid.order[..2], &[0, 1]);
        grid.separate(0).unwrap();
        assert_eq!(grid.bodies[0].x, -3.2);
        grid.separate(1).unwrap();
        assert_eq!(grid.bodies[1].x, 8. + (16. - 11.2) * 0.25);
    }

    #[test]
    fn all_large_dead_t3_and_coincident() {
        let mut grid = Grid::new();
        grid.bodies[0] = body(0., 30., 0);
        grid.bodies[1] = body(8., 30., T3);
        grid.bodies[2] = body(0., 30., 0);
        grid.build(3).unwrap();
        grid.separate(1).unwrap();
        assert_eq!(grid.bodies[1].x, 8.);
        grid.bodies[1].flags |= DEAD;
        grid.separate(0).unwrap();
        assert_eq!(grid.bodies[0].x, 0.);
        grid.bodies[1].flags = 0;
        grid.separate(0).unwrap();
        assert_eq!(grid.bodies[0].x, -19.5);
    }
}

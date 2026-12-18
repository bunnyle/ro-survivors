"""Import Al De Baran's Clock Tower hall and music, preserving the supplied minimap."""
from build_native_stage import import_native_stage
from build_pyramid_assets import ASSETS, MapCrop


# The 180 x 172 screenshot starts at (169, 169) on the 512 x 512 client
# minimap. Convert its edges to the 300 x 300 north-up collision grid.
HALL = MapCrop(
    bounds=(78, 78, 222, 222),
    rooms=((99, 99, 204, 200),),
    start=(185, 146),
)

if __name__ == "__main__":
    sprites = ("punk", "rideword", "clock", "alarm", "elder", "c_tower_manager", "timeholder")
    import_native_stage("c_tower2", "clock_tower", [(name, name) for name in sprites],
                        __doc__, crop=HALL, minimap_path=ASSETS/"maps/c_tower2/minimap.png")

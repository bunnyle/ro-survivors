"""Import the southeast courtyard and BGM of Geffen Dungeon 2F with the 3F monsters."""
from build_native_stage import import_native_stage
from build_pyramid_assets import MapCrop


# North-up client coordinates. The east fence turns west at row 214.
# Leave scenery behind the walls for the camera, but close both side gates.
COURTYARD = MapCrop(
    bounds=(120, 150, 264, 294),
    rooms=((150, 178, 236, 214), (150, 214, 220, 268)),
    start=(185, 246),
)


if __name__ == "__main__":
    # gef_dun02 in navi_mob_tw.lub. Ghoul, Whisper and Hunter Fly already ship with the game.
    import_native_stage("gef_dun01", "geffen_dungeon", (
        ("nightmare", "nightmare"), ("deviruchi", "deviruchi"),
        ("marionette", "marionette"), ("doppelganger", "doppelganger"),
    ), __doc__, crop=COURTYARD)

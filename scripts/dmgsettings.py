import os

app_path = os.environ["MARKLITE_APP_PATH"]
bg_path = os.environ.get("MARKLITE_DMG_BG", "")
guide_path = os.environ.get("MARKLITE_GUIDE_TXT", "")

format = "UDZO"
compression_level = 9

files = [app_path]
if guide_path and os.path.exists(guide_path):
    files.append(guide_path)

symlinks = {"Applications": "/Applications"}

if bg_path and os.path.exists(bg_path):
    background = bg_path

show_status_bar = False
show_tab_view = False
show_toolbar = False
show_pathbar = False
show_sidebar = False
sidebar_width = 180

window_rect = ((160, 120), (720, 504))
default_view = "icon-view"
arrange_by = None
grid_offset = (0, 0)
grid_spacing = 100
scroll_position = (0, 0)
label_pos = "bottom"
text_size = 12
icon_size = 80

icon_locations = {
    "MarkLite.app": (195, 168),
    "Applications": (525, 168),
}
if guide_path and os.path.exists(guide_path):
    icon_locations[os.path.basename(guide_path)] = (360, 326)

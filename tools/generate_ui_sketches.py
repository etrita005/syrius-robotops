"""
generate_ui_sketches.py
Quickly produce PNG wireframe sketches for key RobotOps Studio screens.
Uses Pillow for wireframes and the workspace Playwright installation for mapping.

Run:  python tools/generate_ui_sketches.py [--robot-visualization | --robot-mapping]
Output: documents/ui-ux/{module}/*.png
"""

import os
import subprocess
import sys

if __name__ == "__main__" and sys.argv[1:] == ["--robot-mapping"]:
    workspace = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src")
    subprocess.run(
        ["node", "--import", "tsx", "scripts/robot-mapping/render.tsx"],
        cwd=workspace,
        check=True,
    )
    raise SystemExit(0)

from PIL import Image, ImageDraw, ImageFont

BASE_DIR = os.path.join(os.path.dirname(__file__), "..", "documents", "ui-ux")
SOL_DIR = os.path.join(BASE_DIR, "solution-management")
ROBOTS_DIR = os.path.join(SOL_DIR, "robots")
ROBOT_CSV_DIR = os.path.join(ROBOTS_DIR, "import-export")
ROBOT_VISUALIZATION_DIR = os.path.join(ROBOTS_DIR, "robot-visualization")
TASKS_DIR = os.path.join(SOL_DIR, "tasks")
ARTIFACT_DIR = os.path.join(BASE_DIR, "artifact-management")
SYSTEM_LOGS_DIR = os.path.join(BASE_DIR, "system-logs")
os.makedirs(SOL_DIR, exist_ok=True)
os.makedirs(ROBOTS_DIR, exist_ok=True)
os.makedirs(ROBOT_CSV_DIR, exist_ok=True)
os.makedirs(ROBOT_VISUALIZATION_DIR, exist_ok=True)
os.makedirs(TASKS_DIR, exist_ok=True)
os.makedirs(ARTIFACT_DIR, exist_ok=True)
os.makedirs(SYSTEM_LOGS_DIR, exist_ok=True)
DOWNLOAD_ALPHA2_DIR = os.path.join(BASE_DIR, "download-alpha2-map")
os.makedirs(DOWNLOAD_ALPHA2_DIR, exist_ok=True)
APP_INSTALL_DIR = os.path.join(BASE_DIR, "app-installation")
os.makedirs(APP_INSTALL_DIR, exist_ok=True)
INSTALL_DEB_DIR = os.path.join(BASE_DIR, "install-deb-package")
os.makedirs(INSTALL_DEB_DIR, exist_ok=True)
BLACKBOX_DIR = os.path.join(BASE_DIR, "blackbox-log-collection")
os.makedirs(BLACKBOX_DIR, exist_ok=True)
UPDATE_ALGORITHM_CONFIG_DIR = os.path.join(BASE_DIR, "update-algorithm-config")
os.makedirs(UPDATE_ALGORITHM_CONFIG_DIR, exist_ok=True)
UPDATE_VRS_CONFIG_DIR = os.path.join(BASE_DIR, "update-vrs-config")
os.makedirs(UPDATE_VRS_CONFIG_DIR, exist_ok=True)
UPDATE_FLAGFILE_CONFIG_DIR = os.path.join(BASE_DIR, "update-flagfile-config")
os.makedirs(UPDATE_FLAGFILE_CONFIG_DIR, exist_ok=True)
UPGRADE_ALPHA19_MOVEBASE_DIR = os.path.join(BASE_DIR, "upgrade-alpha19-movebase")
os.makedirs(UPGRADE_ALPHA19_MOVEBASE_DIR, exist_ok=True)

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def get_font(size: int) -> ImageFont.FreeTypeFont:
    """Try to load a system TTF; fall back to default bitmap font."""
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/System/Library/Fonts/Helvetica.ttc",
        "C:/Windows/Fonts/arial.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()

FONT_LG = get_font(20)
FONT_MD = get_font(14)
FONT_SM = get_font(12)
FONT    = get_font(13)

def draw_button(draw, bbox, text, bg="#e0e0e0", fg="#161616", font=FONT):
    x1, y1, x2, y2 = bbox
    draw.rectangle(bbox, fill=bg, outline="#c6c6c6", width=1)
    tw, th = draw.textsize(text, font=font) if hasattr(draw, "textsize") else (len(text)*7, 14)
    draw.text(((x1+x2-tw)//2, (y1+y2-th)//2), text, fill=fg, font=font)

def draw_input(draw, bbox, placeholder="", font=FONT):
    x1, y1, x2, y2 = bbox
    draw.rectangle(bbox, fill="white", outline="#8d8d8d", width=1)
    if placeholder:
        draw.text((x1+8, (y1+y2)//2-6), placeholder, fill="#a8a8a8", font=font)

def draw_icon_button(draw, bbox, icon):
    x1, y1, x2, y2 = bbox
    draw.rectangle(bbox, fill="white", outline="#e0e0e0", width=1)
    cx, cy = (x1 + x2) // 2, (y1 + y2) // 2
    color = "#161616"
    if icon == "power":
        draw.arc([cx-7, cy-6, cx+7, cy+8], start=135, end=405, fill=color, width=2)
        draw.line([(cx, cy-9), (cx, cy)], fill=color, width=2)
    elif icon == "restart":
        draw.arc([cx-8, cy-8, cx+8, cy+8], start=35, end=330, fill=color, width=2)
        draw.polygon([(cx+4, cy-10), (cx+11, cy-8), (cx+7, cy-2)], fill=color)
    elif icon == "diagnostics":
        draw.line([(cx-11, cy), (cx-6, cy), (cx-3, cy-7), (cx+2, cy+7), (cx+6, cy), (cx+11, cy)], fill=color, width=2)
    elif icon == "visualization":
        draw.ellipse([cx-11, cy-6, cx+11, cy+6], outline=color, width=2)
        draw.ellipse([cx-3, cy-3, cx+3, cy+3], fill=color)


def draw_card(draw, bbox, title, desc, tags, corrupted=False):
    x1, y1, x2, y2 = bbox
    fill = "#fff0f0" if corrupted else "white"
    draw.rectangle(bbox, fill=fill, outline="#e0e0e0", width=1)
    draw.text((x1+16, y1+12), title, fill="#161616", font=FONT_MD)
    draw.text((x1+16, y1+36), desc[:80], fill="#525252", font=FONT_SM)
    tx = x1 + 16
    for t in tags[:3]:
        tw = len(t)*7 + 12
        draw.rounded_rectangle([tx, y1+58, tx+tw, y1+76], radius=4, fill="#e0e0e0")
        draw.text((tx+6, y1+60), t, fill="#161616", font=FONT_SM)
        tx += tw + 6
    draw_button(draw, (x2-140, y1+14, x2-70, y1+42), "Open")
    draw_button(draw, (x2-60, y1+14, x2-16, y1+42), "Delete", bg="#fa4d56", fg="white")

def draw_common_header(draw, W, active="solutions"):
    draw.rectangle([0, 0, W, 56], fill="#161616")
    draw.text((20, 18), "RobotOps Studio", fill="white", font=FONT_LG)
    items = [("solutions", "Solutions", 280),
             ("artifacts", "Artifacts", 380),
             ("system-logs", "System Logs", 480)]
    for key, label, x in items:
        color = "white" if key == active else "#8d8d8d"
        draw.text((x, 22), label, fill=color, font=FONT_MD)
    draw.text((W-140, 22), "v1.0.0", fill="#8d8d8d", font=FONT_SM)

def draw_active_solution_bar(draw, W):
    draw.rectangle([0, 56, W, 96], fill="#e8e8e8")
    draw.text((20, 64), "Active Solution:  Customer A — Site Alpha", fill="#161616", font=FONT_MD)
    draw_button(draw, (W-180, 62, W-100, 90), "Switch")
    draw_button(draw, (W-90, 62, W-20, 90), "Settings")

def draw_sidebar(draw, H, active_index=0):
    draw.rectangle([0, 96, 220, H], fill="#f4f4f4", outline="#e0e0e0", width=1)
    nav_items = ["Robots", "Tasks"]
    for i, item in enumerate(nav_items):
        y = 120 + i*44
        fill = "#e0e0e0" if i == active_index else None
        if fill:
            draw.rectangle([4, y-4, 216, y+32], fill=fill)
        draw.text((24, y), item, fill="#161616", font=FONT)

# ---------------------------------------------------------------------------
# Solution Management: 01 — Solution Selector (landing page)
# ---------------------------------------------------------------------------
def page_solution_selector():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)

    draw_common_header(draw, W)
    draw_active_solution_bar(draw, W)

    draw.text((40, 120), "Solutions", fill="#161616", font=FONT_LG)
    draw_button(draw, (W-200, 120, W-40, 152), "Create solution", bg="#0f62fe", fg="white")
    draw_input(draw, (40, 120, 400, 152), placeholder="Search solutions...")

    draw_card(draw, (40, 180, W-40, 280),
              "Customer A — Site Alpha",
              "3号楼2层初次部署，共12台机器人。",
              ["customer-a", "building-3"])
    draw_card(draw, (40, 300, W-40, 400),
              "Customer B — Beta",
              "Beta site deployment with 5 robots.",
              ["customer-b", "beta"])
    draw_card(draw, (40, 420, W-40, 520),
              "Customer C — Gamma (corrupted)",
              "Metadata unreadable",
              [], corrupted=True)

    path = os.path.join(SOL_DIR, "01_solution_selector.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Solution Management: 02 — Create Solution Modal
# ---------------------------------------------------------------------------
def page_create_solution():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_solution_selector()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 200, 600, 400
    draw.rectangle([mx, my, mx+mw, my+mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx+24, my+20), "Create solution", fill="#161616", font=FONT_LG)
    draw_input(draw, (mx+24, my+80, mx+mw-24, my+114), placeholder="Name *")
    draw_input(draw, (mx+24, my+130, mx+mw-24, my+230), placeholder="Description")
    draw_input(draw, (mx+24, my+250, mx+mw-24, my+284), placeholder="Tags (comma-separated)")
    draw_button(draw, (mx+mw-220, my+mh-60, mx+mw-120, my+mh-28), "Cancel")
    draw_button(draw, (mx+mw-110, my+mh-60, mx+mw-24, my+mh-28), "Create", bg="#0f62fe", fg="white")

    path = os.path.join(SOL_DIR, "02_create_solution.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Solution Management: 03 — Delete Solution Confirm Modal
# ---------------------------------------------------------------------------
def page_delete_solution_confirm():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_solution_selector()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 350, 250, 500, 220
    draw.rectangle([mx, my, mx+mw, my+mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx+24, my+20), "Delete solution", fill="#161616", font=FONT_LG)
    draw.text((mx+24, my+70), "This action is destructive and cannot be undone.", fill="#525252", font=FONT_MD)
    draw.text((mx+24, my+100), "All sub-resources will be permanently deleted.", fill="#525252", font=FONT_MD)
    draw_button(draw, (mx+mw-220, my+mh-60, mx+mw-120, my+mh-28), "Cancel")
    draw_button(draw, (mx+mw-110, my+mh-60, mx+mw-24, my+mh-28), "Delete solution", bg="#fa4d56", fg="white")

    path = os.path.join(SOL_DIR, "03_delete_confirm.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Solution Management: 04 — Main Workspace (after selecting a solution)
# ---------------------------------------------------------------------------
def page_main_workspace():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)

    draw_common_header(draw, W)
    draw_active_solution_bar(draw, W)
    draw_sidebar(draw, H, active_index=0)

    draw.text((260, 120), "Robots", fill="#161616", font=FONT_LG)
    draw.text((260, 170), "Select a robot to view details or perform actions.", fill="#525252", font=FONT_MD)

    path = os.path.join(SOL_DIR, "04_main_workspace.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Robots: 01 — Thumbnail View (default)
# ---------------------------------------------------------------------------
def page_robots_grid_view():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)

    draw_common_header(draw, W)
    draw_active_solution_bar(draw, W)
    draw_sidebar(draw, H, active_index=0)

    draw.text((260, 116), "<  Solutions", fill="#0f62fe", font=FONT_MD)
    draw.text((260, 140), "Robots", fill="#161616", font=FONT_LG)
    draw_button(draw, (700, 126, 850, 158), "Download Template")
    draw_button(draw, (860, 126, 970, 158), "Import CSV", bg="#0f62fe", fg="white")
    draw_button(draw, (980, 126, 1100, 158), "Export CSV")

    draw_input(draw, (260, 180, 520, 214), placeholder="Search by alias, address, model or SN...")
    draw_button(draw, (540, 180, 660, 214), "Add Robot", bg="#0f62fe", fg="white")
    draw_button(draw, (720, 180, 860, 214), "Batch Delete (2)", bg="#fa4d56", fg="white")
    draw_button(draw, (880, 180, 946, 214), "Sort")
    draw_button(draw, (966, 180, 1026, 214), "Grid", bg="#0f62fe", fg="white")
    draw_button(draw, (1036, 180, 1096, 214), "List")

    cards = [
        ("AGV-01", "192.168.1.101:22", "X100", "SN123456", "2.3.1"),
        ("AGV-02", "192.168.1.102:22", "X100", "SN123457", "2.3.1"),
        ("AGV-03", "robot-03.local:22", "X200", "SN789012", "2.4.0"),
        ("AGV-04", "192.168.1.104:22", "X100", "SN123458", "2.3.2"),
        ("AGV-05", "192.168.1.105:22", "X300", "SN999001", "2.5.0"),
    ]
    card_w, card_h = 280, 210
    gap = 20
    cols = 3
    for i, (alias, address, model, sn, osver) in enumerate(cards):
        col = i % cols
        row = i // cols
        cx = 260 + col * (card_w + gap)
        cy = 220 + row * (card_h + gap)
        draw.rectangle([cx, cy, cx+card_w, cy+card_h], fill="white", outline="#e0e0e0", width=1)
        cb_x, cb_y = cx+12, cy+12
        draw.rectangle([cb_x, cb_y, cb_x+16, cb_y+16], outline="#555", width=1)
        if i == 0:
            draw.line([(cb_x+3, cb_y+8), (cb_x+7, cb_y+12), (cb_x+13, cb_y+4)], fill="#0f62fe", width=2)
        icon_cx, icon_cy = cx + card_w//2, cy + 50
        draw.ellipse([icon_cx-28, icon_cy-28, icon_cx+28, icon_cy+28], fill="#e0e0e0", outline="#c6c6c6", width=1)
        draw.text((icon_cx-18, icon_cy-8), "Robot", fill="#8d8d8d", font=FONT_SM)
        draw.text((cx+12, cy+90), alias, fill="#161616", font=FONT_MD)
        draw.text((cx+12, cy+114), f"{address}  |  {model}", fill="#525252", font=FONT_SM)
        draw.text((cx+12, cy+134), f"SN: {sn}", fill="#525252", font=FONT_SM)
        draw.text((cx+12, cy+154), f"megacosmOS: {osver}", fill="#525252", font=FONT_SM)
        # Power, diagnostics and visualization controls are icon buttons.
        draw_icon_button(draw, (cx+card_w-150, cy+card_h-34, cx+card_w-118, cy+card_h-8), "power")
        draw_icon_button(draw, (cx+card_w-114, cy+card_h-34, cx+card_w-82, cy+card_h-8), "restart")
        draw_icon_button(draw, (cx+card_w-78, cy+card_h-34, cx+card_w-46, cy+card_h-8), "diagnostics")
        draw_icon_button(draw, (cx+card_w-42, cy+card_h-34, cx+card_w-10, cy+card_h-8), "visualization")

    path = os.path.join(ROBOTS_DIR, "01_grid_view.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Robots: 02 — List View
# ---------------------------------------------------------------------------
def page_robots_list_view():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)

    draw_common_header(draw, W)
    draw_active_solution_bar(draw, W)
    draw_sidebar(draw, H, active_index=0)

    draw.text((260, 116), "<  Solutions", fill="#0f62fe", font=FONT_MD)
    draw.text((260, 140), "Robots", fill="#161616", font=FONT_LG)
    draw_button(draw, (700, 126, 850, 158), "Download Template")
    draw_button(draw, (860, 126, 970, 158), "Import CSV", bg="#0f62fe", fg="white")
    draw_button(draw, (980, 126, 1100, 158), "Export CSV")

    draw_input(draw, (260, 180, 520, 214), placeholder="Search by alias, address, model or SN...")
    draw_button(draw, (540, 180, 660, 214), "Add Robot", bg="#0f62fe", fg="white")
    draw_button(draw, (720, 180, 860, 214), "Batch Delete (2)", bg="#fa4d56", fg="white")
    draw_button(draw, (880, 180, 946, 214), "Sort")
    draw_button(draw, (966, 180, 1026, 214), "Grid")
    draw_button(draw, (1036, 180, 1096, 214), "List", bg="#0f62fe", fg="white")

    y = 240
    draw.rectangle([260, y, W-40, y+36], fill="#e0e0e0")
    cols = [
        ("", 268), ("Alias", 298), ("Address", 396), ("Model", 524),
        ("Robot SN", 604), ("ThingId", 692), ("megacosmOS", 800), ("Actions", 940)
    ]
    for text, cx in cols:
        draw.text((cx, y+8), text, fill="#161616", font=FONT_MD)

    rows = [
        (True, "AGV-01", "192.168.1.101:22", "X100", "SN123456", "thing-abc-001", "2.3.1"),
        (False, "AGV-02", "192.168.1.102:22", "X100", "SN123457", "thing-abc-002", "2.3.1"),
        (False, "AGV-03", "robot-03.local:22", "X200", "SN789012", "thing-abc-003", "2.4.0"),
    ]
    for i, (checked, alias, address, model, sn, things, osver) in enumerate(rows):
        y = 280 + i*44
        fill = "white" if i % 2 == 0 else "#fafafa"
        draw.rectangle([260, y, W-40, y+40], fill=fill, outline="#e0e0e0", width=1)
        cb_x, cb_y = 270, y+10
        draw.rectangle([cb_x, cb_y, cb_x+16, cb_y+16], outline="#555", width=1)
        if checked:
            draw.line([(cb_x+3, cb_y+8), (cb_x+7, cb_y+12), (cb_x+13, cb_y+4)], fill="#0f62fe", width=2)
        draw.text((298, y+10), alias, fill="#161616", font=FONT_SM)
        draw.text((396, y+10), address, fill="#525252", font=FONT_SM)
        draw.text((524, y+10), model, fill="#525252", font=FONT_SM)
        draw.text((604, y+10), sn, fill="#525252", font=FONT_SM)
        draw.text((692, y+10), things, fill="#525252", font=FONT_SM)
        draw.text((800, y+10), osver, fill="#525252", font=FONT_SM)
        # Power, diagnostics and visualization actions are icon buttons.
        draw_icon_button(draw, (882, y+6, 910, y+34), "power")
        draw_icon_button(draw, (914, y+6, 942, y+34), "restart")
        draw_icon_button(draw, (946, y+6, 974, y+34), "diagnostics")
        draw_icon_button(draw, (978, y+6, 1006, y+34), "visualization")
        draw_button(draw, (1010, y+6, 1070, y+34), "Details", font=FONT_SM)
        draw_button(draw, (1074, y+6, 1130, y+34), "Delete", bg="#fa4d56", fg="white", font=FONT_SM)

    path = os.path.join(ROBOTS_DIR, "02_list_view.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Robots: 03 — Add Robot Modal
# ---------------------------------------------------------------------------
def page_add_robot_modal():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_robots_grid_view()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 350, 220, 500, 300
    draw.rectangle([mx, my, mx+mw, my+mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx+24, my+20), "Add Robot", fill="#161616", font=FONT_LG)
    draw_input(draw, (mx+24, my+80, mx+mw-24, my+114), placeholder="IP:port or mDNS:port (e.g. 192.168.1.101:22)")
    draw.text((mx+24, my+120), "Address *", fill="#525252", font=FONT_SM)
    draw_input(draw, (mx+24, my+140, mx+mw-24, my+174), placeholder="Robot alias")
    draw.text((mx+24, my+180), "Alias", fill="#525252", font=FONT_SM)
    draw_button(draw, (mx+mw-220, my+mh-60, mx+mw-120, my+mh-28), "Cancel")
    draw_button(draw, (mx+mw-110, my+mh-60, mx+mw-24, my+mh-28), "Add", bg="#0f62fe", fg="white")

    path = os.path.join(ROBOTS_DIR, "03_add_robot_modal.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Robots: 04 — Robot Detail Modal (section-based layout)
# ---------------------------------------------------------------------------
def page_robot_detail_modal():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_robots_grid_view()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 180, 40, 840, 720
    draw.rectangle([mx, my, mx+mw, my+mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx+24, my+20), "Robot Details — AGV-01", fill="#161616", font=FONT_LG)

    cy = my + 56
    card_w = mw - 48
    card_x = mx + 24

    def draw_section_card(header_text, body_height, has_read_button=False, draw_body_fn=None):
        nonlocal cy
        header_h = 32
        body_y = cy + header_h
        card_h = header_h + body_height
        # Card outline
        draw.rounded_rectangle([card_x, cy, card_x + card_w, cy + card_h], radius=4, outline="#e0e0e0", width=1)
        # Header bar
        draw.rectangle([card_x + 1, cy + 1, card_x + card_w - 1, cy + header_h - 1], fill="#f4f4f4")
        draw.line([(card_x, cy + header_h), (card_x + card_w, cy + header_h)], fill="#e0e0e0", width=1)
        # Header text
        draw.text((card_x + 14, cy + 8), header_text, fill="#161616", font=FONT_MD)
        if has_read_button:
            draw_button(draw, (card_x + card_w - 80, cy + 5, card_x + card_w - 20, cy + 27), "Read", bg="#e0e0e0", fg="#161616", font=FONT_SM)
        if draw_body_fn:
            draw_body_fn(card_x + 14, body_y + 10)
        cy += card_h + 12

    # Section 1: Basic Info
    def draw_basic_info(bx, by):
        y = by
        fields = [
            ("Alias", "AGV-01", True),
            ("Address", "192.168.1.101:22", True),
            ("Model", "X100", False),
            ("Robot SN", "SN-123456", False),
            ("ThingId", "THING-789012", False),
            ("Vendor ID", "SYRIUS", False),
            ("Product ID", "X100-STD", False),
            ("Mainboard SN", "SyriusRobotics", False),
            ("Mainboard ID", "WWVU0100", False),
            ("Main SOM SN", "1420124249", False),
        ]
        for label, value, editable in fields:
            draw.text((bx, y), label, fill="#525252", font=FONT_SM)
            if editable:
                draw_input(draw, (bx + 140, y - 2, card_x + card_w - 16, y + 20), placeholder=value)
            else:
                draw.text((bx + 140, y), value, fill="#161616", font=FONT_SM)
            y += 23
    draw_section_card("Basic Info", 240, draw_body_fn=draw_basic_info)

    # Section 2: Software Versions
    def draw_software_versions(bx, by):
        y = by
        for name, ver in [("megacosmOS", "2.3.1"), ("Movebase", "3.0.0"), ("GGR", "2.4.8084"), ("L4T", "buzzard-v1.945")]:
            draw.text((bx, y), name + ":", fill="#525252", font=FONT_SM)
            draw.text((bx + 140, y), ver, fill="#161616", font=FONT_SM)
            y += 23
    draw_section_card("Software Versions", 105, draw_body_fn=draw_software_versions)

    # Section 3: Hardware Versions
    def draw_hardware_versions(bx, by):
        y = by
        cols = [("Name", 100), ("Firmware version", 220), ("Hardware version", 340), ("SN", 460), ("Hardware ID", 540), ("Status", 640)]
        draw.rectangle([bx, y, card_x + card_w - 16, y + 22], fill="#e0e0e0")
        for label, cx in cols:
            draw.text((bx + cx - 100 + 4, y + 4), label, fill="#161616", font=FONT_SM)
        y += 28
        draw.text((bx + 40, y), "(empty)", fill="#a8a8a8", font=FONT_SM)
    draw_section_card("Hardware Versions", 60, has_read_button=True, draw_body_fn=draw_hardware_versions)

    # Section 4: Other Info
    def draw_other_info(bx, by):
        draw.text((bx, by), "No data", fill="#a8a8a8", font=FONT_SM)
    draw_section_card("Other Info", 36, has_read_button=True, draw_body_fn=draw_other_info)

    # Footer buttons
    draw_button(draw, (mx+mw-240, my+mh-60, mx+mw-140, my+mh-28), "Close")
    draw_button(draw, (mx+mw-130, my+mh-60, mx+mw-36, my+mh-28), "Save", bg="#0f62fe", fg="white")

    path = os.path.join(ROBOTS_DIR, "04_robot_detail_modal.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Robots: 05 — Shutdown / Reboot Confirm Modal
# ---------------------------------------------------------------------------
def page_robot_diagnostics_modal():
    img = Image.new("RGB", (1200, 900), "#8d8d8d")
    draw = ImageDraw.Draw(img)
    draw.rectangle((160, 64, 1040, 868), fill="white")
    draw.text((184, 88), "Diagnostics · AGV-01 · 192.168.1.101 · ThingId: M000000000000", fill="#161616", font=FONT_LG)
    draw.text((1002, 82), "x", fill="#161616", font=FONT_LG)
    draw.text((184, 144), "LiDAR / Sonar Obstacle Detection", fill="#161616", font=FONT_MD)
    draw.rectangle((184, 169, 418, 172), fill="#0f62fe")
    draw.text((184, 196), "Acquisition period (s)", fill="#525252", font=FONT_SM)
    draw_input(draw, (184, 218, 308, 250), "1")
    draw_button(draw, (324, 218, 404, 250), "Start")
    draw_button(draw, (412, 218, 492, 250), "Stop", bg="#393939", fg="white")
    draw.text((508, 226), "Collecting", fill="#161616", font=FONT_MD)
    draw.text((184, 276), "Latest sensor data timestamp: 1800000001.750", fill="#161616", font=FONT_MD)
    for i, group in enumerate(("LiDAR filters", "Line LiDAR filters")):
        y = 306 + i * 88
        draw.text((184, y), group, fill="#161616", font=FONT_MD)
        for x, label, value in zip((184, 464, 744), ("Min Range (m)", "Excluded Intensity Min", "Excluded Intensity Max"), (("0.1", "0.025")[i], "", "")):
            draw.text((x, y + 22), label, fill="#525252", font=FONT_SM)
            draw_input(draw, (x, y + 40, x + 256, y + 69), value)
    draw.text((184, 482), "Leave both intensity limits blank to disable intensity filtering.", fill="#525252", font=FONT_SM)
    for i, row in enumerate([
        ("Sensor", "Min Range (m)", "Max Range (m)", "Samples Received"),
        ("LiDAR (expected 2)", "", "", ""),
        ("Instance 0", "0.40", "2.50", "1200"),
        ("Instance 1", "—", "—", "80"),
        ("Line LiDAR (expected 8)", "", "", ""),
        ("Instance 0", "0.18", "1.28", "640"),
        ("Sonar (expected 8)", "", "", ""),
        ("Instance 7", "0.11", "0.85", "10"),
    ]):
        y = 510 + i * 38
        draw.rectangle((184, y, 1016, y + 37), fill="#e0e0e0" if not row[1] or i == 0 else "#f4f4f4")
        for x, text in zip((200, 465, 650, 835), row):
            draw.text((x, y + 10), text, fill="#161616", font=FONT_MD)
    img.save(os.path.join(ROBOTS_DIR, "06_robot_diagnostics.png"))


# ---------------------------------------------------------------------------
# Robots / robot_visualization (full page, not a modal)
# ---------------------------------------------------------------------------
def draw_robot_visualization_page(filename, alias, address, ssh_port, things_id, transport, ws_status, local_port=None, navigation=None):
    W, H = (1484 if navigation else 1440), 960
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    draw_common_header(draw, W)
    draw_active_solution_bar(draw, W)
    draw_sidebar(draw, H, active_index=0)

    draw.text((244, 108), "Solutions > Customer A - Site Alpha > Robots > robot_visualization", fill="#525252", font=FONT_SM)
    title = f"robot_visualization · {alias} · {address} · SSH: {ssh_port} · WS: 10081"
    if things_id:
        title += f" · ThingId: {things_id}"
    draw.text((244, 134), title, fill="#161616", font=FONT_LG)
    draw.text((1456, 144), "Back to Robots   ←", fill="#0f62fe", font=FONT_MD, anchor="rm")

    connected = ws_status == "CONNECTED"
    tunneled = transport == "SSH tunnel"
    status_color = "#24a148" if connected else "#525252"

    def readonly_field(x, y, width, label, value):
        draw.text((x, y), label, fill="#525252", font=FONT_SM)
        draw.rectangle((x, y+20, x+width, y+50), fill="#f4f4f4", outline="#c6c6c6", width=1)
        draw.text((x+8, y+28), value, fill="#161616", font=FONT_SM)

    # Left column: connection and layers
    draw.rectangle((244, 174, 524, 552), fill="white", outline="#e0e0e0", width=1)
    draw.text((260, 190), "Robot Connection", fill="#161616", font=FONT_MD)
    readonly_field(260, 216, 248, "Robot IP Address", address)
    readonly_field(260, 274, 248, "WebSocket Port", "10081")
    readonly_field(260, 332, 248, "Transport", transport)
    draw.text((260, 398), "WebSocket status", fill="#525252", font=FONT_SM)
    draw.ellipse((260, 422, 270, 432), fill=status_color)
    draw.text((278, 417), ws_status, fill=status_color, font=FONT_MD)
    if tunneled:
        draw.text((260, 448), "Tunnel: READY", fill="#24a148", font=FONT_SM)
        endpoint = f"ws://127.0.0.1:{local_port}"
    else:
        draw.text((260, 448), "Tunnel: Not required", fill="#525252", font=FONT_SM)
        endpoint = f"ws://{address}:10081"
    draw.text((260, 472), endpoint, fill="#525252", font=FONT_SM)
    if connected:
        draw_button(draw, (260, 506, 366, 538), "Connect", bg="#e0e0e0", fg="#a8a8a8")
        draw_button(draw, (374, 506, 508, 538), "Disconnect", bg="#393939", fg="white")
    else:
        draw_button(draw, (260, 506, 366, 538), "Disconnect", bg="#e0e0e0", fg="#a8a8a8")
        draw_button(draw, (374, 506, 508, 538), "Connect", bg="#0f62fe", fg="white")

    draw.rectangle((244, 568, 524, 914), fill="white", outline="#e0e0e0", width=1)
    draw.text((260, 584), "Layers", fill="#161616", font=FONT_MD)
    layers = [("Global Map", "#8d8d8d"), ("Robot Footprint", "#24a148"), ("Laser Point Cloud", "#fa4d56"),
              ("Global CSpace", "#f1c21b"), ("Global Path", "#0f62fe"), ("Hybrid A* Path", "#8a3ffc"),
              ("Other Robots", "#0072c3")]
    for i, (label, color) in enumerate(layers):
        y = 622 + i*38
        draw.rectangle((260, y, 274, y+14), fill="white", outline="#525252", width=1)
        draw.line((263, y+7, 267, y+11, 273, y+3), fill="#0f62fe", width=2)
        draw.rectangle((284, y+2, 298, y+12), fill=color)
        draw.text((308, y), label, fill="#161616", font=FONT_SM)
    draw.text((260, 892), "Layer preferences do not store robot identity.", fill="#8d8d8d", font=FONT_SM)

    # Center column: stage, main view and imagery
    draw.rectangle((540, 174, 1100, 222), fill="white", outline="#e0e0e0", width=1)
    draw.text((556, 186), "Live operations", fill="#161616", font=FONT_MD)
    draw.text((556, 204), f"2D  ·  {alias}  ·  Read only", fill="#525252", font=FONT_SM)
    draw.text((1004, 188), "Inspector", fill="#0f62fe", font=FONT_SM)

    draw.rectangle((540, 238, 1100, 746), fill="white", outline="#e0e0e0", width=1)
    draw.rectangle((541, 239, 1099, 282), fill="#f4f4f4")
    tools = [("Fit", 548, 586), ("Robot", 590, 642), ("Follow", 646, 700), ("+", 704, 728), ("-", 732, 756),
             ("L", 760, 806), ("R", 810, 856), ("Grid", 860, 902), ("Axes", 906, 948),
             ("Measure", 952, 1010), ("Screenshot", 1014, 1092)]
    for label, x1, x2 in tools:
        draw_button(draw, (x1, 246, x2, 274), label, font=FONT_SM)

    draw.rectangle((541, 283, 1099, 745), fill="#f8f9fa")
    for x in range(565, 1090, 42):
        draw.line((x, 283, x, 745), fill="#e0e0e0", width=1)
    for y in range(307, 745, 42):
        draw.line((541, y, 1099, y), fill="#e0e0e0", width=1)
    draw.line((820, 283, 820, 745), fill="#a8a8a8", width=2)
    draw.line((541, 514, 1099, 514), fill="#a8a8a8", width=2)

    if navigation:
        # Occupancy cells under the existing pose, paths and laser scan.
        draw.rectangle((565, 330, 1075, 701), outline="#74818c", width=3)
        for x, y in [(584, 417), (757, 417), (935, 417), (584, 555), (935, 555)]:
            for i in range(4):
                draw.rectangle((x+i*33, y, x+i*33+29, y+40), fill="#d3dbe0", outline="#87939c")
        draw.line((730, 466, 730, 484), fill="#005d5d", width=3)
        draw.line((721, 475, 739, 475), fill="#005d5d", width=3)
    if connected:
        global_path = [(580, 690), (620, 650), (660, 610), (730, 590), (760, 540), (850, 480), (920, 380), (1040, 340)]
        if navigation:
            global_path = [(820, 618), (850, 480), (913, 465), (913, 380), (1010, 380)]
        if navigation in ("dock", "lift"):
            global_path = [(820, 618), (850, 480), (913, 465), (913, 380)]
        if navigation in ("charge", "depart"):
            global_path = [(820, 618), (715, 525), (715, 380), (680, 380)]
        if navigation in ("unlift", "undock", "completed"):
            global_path = [(1010, 380), (913, 380), (913, 479), (951, 517)]
        draw.line(global_path, fill="#0f62fe", width=5, joint="curve")
        local_path = global_path[:3] if navigation else [(820, 616), (850, 565), (850, 480), (900, 430)]
        draw.line(local_path, fill="#8a3ffc", width=3)
        end_x, end_y = global_path[-1]
        draw.ellipse((end_x-8, end_y-8, end_x+8, end_y+8), outline="#0f62fe", width=3)
        arrival = navigation in NAVIGATION_POSES
        rx, ry = NAVIGATION_POSES.get(navigation, (820, 618))
        robot = [(rx, ry-28), (rx-28, ry+28), (rx+28, ry+28)]
        draw.polygon(robot, fill="#24a148", outline="#161616")
        draw.line((rx, ry, rx, ry-44), fill="#161616", width=3)
        for dx, dy in [(-130, -80), (-90, -130), (-35, -150), (35, -150), (90, -130), (130, -80)]:
            if arrival:
                dx, dy = dx//2, dy//2
            draw.line((rx, ry, rx+dx, ry+dy), fill="#fa4d56", width=1)
            draw.ellipse((rx+dx-4, ry+dy-4, rx+dx+4, ry+dy+4), fill="#fa4d56")
        pose_label = (rx-34, ry+31) if arrival else (858, 642)
        draw.text(pose_label, "AGV pose", fill="#161616", font=FONT_SM)
        draw.text((556, 300), "Global Map / Laser / Hybrid A* Path", fill="#525252", font=FONT_SM)
    else:
        draw.text((650, 466), "No robot data", fill="#525252", font=FONT_LG)
        draw.text((612, 496), "Connect to resume visualization.", fill="#525252", font=FONT_MD)
        draw.text((612, 522), "The SSH tunnel remains ready.", fill="#525252", font=FONT_SM)
    draw.text((556, 716), "0      1 m      2 m", fill="#525252", font=FONT_SM)

    draw.rectangle((540, 762, 1100, 914), fill="white", outline="#e0e0e0", width=1)
    draw.text((556, 778), "Images", fill="#161616", font=FONT_MD)
    draw.text((944, 780), "Off by default", fill="#525252", font=FONT_SM)
    for i, label in enumerate(("Camera", "Top camera", "Depth image")):
        x = 556 + i*178
        draw.rectangle((x, 810, x+162, 894), fill="#f4f4f4", outline="#c6c6c6", width=1)
        draw.text((x+12, 824), label, fill="#161616", font=FONT_SM)
        draw.text((x+12, 860), "OFF", fill="#8d8d8d", font=FONT_MD)

    if navigation:
        draw_navigation_inspector(draw, navigation)
        library = navigation in LIBRARY_STATES
        if navigation in ("create", "invalid", "details", "edit"):
            draw_object_dialog(img, navigation)
        directory = os.path.join(ROBOT_VISUALIZATION_DIR, "carriers-and-facilities" if library else "navigation")
        os.makedirs(directory, exist_ok=True)
        img.save(os.path.join(directory, filename))
        return

    # Right column: inspector panels
    draw.rectangle((1116, 174, 1396, 914), fill="white", outline="#e0e0e0", width=1)
    draw.text((1132, 190), "Inspector", fill="#161616", font=FONT_MD)
    draw.line((1132, 216, 1380, 216), fill="#e0e0e0", width=1)
    draw.text((1132, 232), "Robot State", fill="#161616", font=FONT_MD)
    state_rows = [("Pose", "1.20, 2.40, 0.10" if connected else "—"),
                  ("Motion", "NAVIGATING" if connected else "—"),
                  ("Sample age", "0.05 s" if connected else "—")]
    for i, (label, value) in enumerate(state_rows):
        y = 264 + i*26
        draw.text((1132, y), label, fill="#525252", font=FONT_SM)
        draw.text((1240, y), value, fill="#161616", font=FONT_SM)
    draw.line((1132, 350, 1380, 350), fill="#e0e0e0", width=1)
    draw.text((1132, 368), "Path Properties", fill="#161616", font=FONT_MD)
    draw.text((1132, 402), "Global: 128 poses" if connected else "Global: —", fill="#525252", font=FONT_SM)
    draw.text((1132, 430), "Hybrid A*: 42 poses" if connected else "Hybrid A*: —", fill="#525252", font=FONT_SM)
    draw.line((1132, 462, 1380, 462), fill="#e0e0e0", width=1)
    draw.text((1132, 480), "Sensors / Other Robots", fill="#161616", font=FONT_MD)
    draw.text((1132, 514), "IMU: Ready" if connected else "IMU: —", fill="#525252", font=FONT_SM)
    draw.text((1132, 542), "Wheel: Ready" if connected else "Wheel: —", fill="#525252", font=FONT_SM)
    draw.text((1132, 570), "Shadow robots: 1" if connected else "Shadow robots: —", fill="#525252", font=FONT_SM)
    draw.line((1132, 604, 1380, 604), fill="#e0e0e0", width=1)
    draw.text((1132, 622), "Topics / Stats", fill="#161616", font=FONT_MD)
    topics = [("nav_global_map", "2.0 Hz"), ("slam_pose", "20.0 Hz"), ("nav_laser_point_cloud", "10.0 Hz")]
    for i, (topic, rate) in enumerate(topics):
        y = 656 + i*32
        draw.text((1132, y), topic, fill="#525252", font=FONT_SM)
        draw.text((1322, y), rate if connected else "—", fill="#161616", font=FONT_SM)
    draw.line((1132, 758, 1380, 758), fill="#e0e0e0", width=1)
    draw.text((1132, 778), "Map / Mapping Markers", fill="#161616", font=FONT_MD)
    draw.text((1132, 812), "Pivot: 2" if connected else "Pivot: —", fill="#525252", font=FONT_SM)
    draw.text((1132, 850), "Read only: subscribe / unsubscribe", fill="#525252", font=FONT_SM)
    draw.text((1132, 880), "No robot control commands.", fill="#525252", font=FONT_SM)

    path = os.path.join(ROBOT_VISUALIZATION_DIR, filename)
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")
    return img


def page_robot_imagery(img):
    directory = os.path.join(ROBOT_VISUALIZATION_DIR, "imagery")
    os.makedirs(directory, exist_ok=True)
    ink, muted, dark = "#161616", "#525252", "#0d0d0d"
    bars = ["#262626", "#0f62fe", "#da1e28", "#d02670", "#24a148", "#08bdbd", "#f1c21b", "#f4f4f4"]

    def draw_frame(draw, x, y, width, height, source):
        if source == "Depth":
            stops = [(255, 0, 0), (255, 255, 0), (0, 255, 0), (0, 255, 255), (0, 0, 255)]
            for dx in range(width):
                pos = 4 * dx / (width - 1)
                i = min(3, int(pos))
                color = tuple(round(a + (b-a) * (pos-i)) for a, b in zip(stops[i], stops[i+1]))
                draw.line((x+dx, y, x+dx, y+height-1), fill=color)
        else:
            for i, color in enumerate(bars if source == "Camera" else bars[::-1]):
                draw.rectangle((x+i*width//8, y, x+(i+1)*width//8-1, y+height-1), fill=color)

    def viewer(background, source, size, width, height, rate, timestamp, filename):
        overlay = Image.blend(background, Image.new("RGB", background.size, "black"), 0.68)
        draw = ImageDraw.Draw(overlay)
        x, y = (background.width-width)//2, (background.height-height-88)//2
        draw.rectangle((x-1, y-1, x+width, y+height+88), fill="white", outline="#c6c6c6")
        draw.text((x+14, y+22), source, font=get_font(16), fill=ink, anchor="lm")
        draw.text((x+92, y+22), size, font=FONT_SM, fill=muted, anchor="lm")
        draw.text((x+width-22, y+21), "×", font=get_font(22), fill=ink, anchor="mm")
        draw_frame(draw, x, y+44, width, height, source)
        draw.text((x+14, y+height+66), f"t={timestamp:.3f} · {rate:.1f} Hz", font=FONT_SM, fill=muted, anchor="lm")
        draw.text((x+width-14, y+height+66), f"{rate} fps", font=FONT_SM, fill=ink, anchor="rm")
        overlay.save(os.path.join(directory, filename))

    draw = ImageDraw.Draw(img)
    draw.rectangle((541, 763, 1099, 913), fill="white")
    draw.text((556, 770), "Imagery", fill=ink, font=FONT_SM)
    draw.text((556, 785), "3 of 3 streams · independent on/off and rate", fill=muted, font=get_font(10))
    draw.text((1086, 780), "Collapse  ^", fill="#0f62fe", font=FONT_SM, anchor="rm")
    for i, (source, rate) in enumerate((("Camera", "5 fps"), ("Top camera", "Full"), ("Depth", "2 fps"))):
        x = 553+i*181
        draw.rectangle((x, 805, x+173, 901), fill=dark)
        width = 128 if source == "Depth" else 170
        draw_frame(draw, x+(174-width)//2, 805, width, 96, source)
        draw.rectangle((x, 805, x+173, 824), fill="#262626")
        draw.text((x+7, 809), source, fill="white", font=get_font(10))
        draw.ellipse((x+157, 809, x+166, 818), outline="white")
        draw.line((x+165, 817, x+169, 821), fill="white")
        draw.line((x+159, 814, x+164, 814), fill="white")
        draw.line((x+162, 811, x+162, 816), fill="white")
        draw.rectangle((x, 880, x+173, 901), fill="#262626")
        draw.ellipse((x+6, 888, x+11, 893), fill="#42be65")
        draw.text((x+16, 885), "t=11.000", fill="#c6c6c6", font=get_font(10))
        draw.text((x+84, 885), rate + "  v", fill="white", font=get_font(10))
        draw.text((x+147, 885), "On", fill="#78a9ff", font=get_font(10))
    img.save(os.path.join(directory, "01_streams.png"))
    viewer(img, "Camera", "640 × 360 · JPEG", 1152, 648, 5, 11.2, "02_camera.png")

    mobile = Image.new("RGB", (320, 568), "white")
    draw = ImageDraw.Draw(mobile)
    draw.rectangle((0, 0, 319, 47), fill=ink)
    draw.text((14, 14), "RobotOps Studio", fill="white", font=FONT_MD)
    draw.text((16, 70), "Imagery", fill=ink, font=FONT_LG)
    draw.text((16, 100), "Independent camera and depth streams", fill=muted, font=FONT_SM)
    draw.rectangle((16, 372, 303, 536), fill=dark)
    draw.text((32, 504), "t=2.000 · 2.0 Hz", fill="#c6c6c6", font=FONT_SM)
    draw.text((182, 504), "2 fps       On", fill="white", font=FONT_SM)
    viewer(mobile, "Depth", "160 × 120 · RAW", 306, 230, 2, 2, "03_depth_mobile.png")


NAVIGATION_POSES = {"applying": (1010, 380), "lift": (1010, 380), "dock": (913, 380),
                    "unlift": (951, 517), "undock": (951, 517), "completed": (892, 517),
                    "charge": (680, 380), "depart": (592, 380)}

LIBRARY_STATES = ("library", "create", "invalid", "pending", "delete", "details", "edit")


def draw_navigation_inspector(draw, state):
    blue, ink, muted, border = "#0f62fe", "#161616", "#525252", "#d8dce0"
    purple, danger, white = "#6929c4", "#da1e28", "white"
    library = state in LIBRARY_STATES
    phases = {"dock": (1, "Dock", "Retry 1 of 3 in 1 s    ·    Failed to detect dock"),
              "lift": (1, "Lift", "Dock complete    ·    Set Bay cart after lift"),
              "unlift": (3, "Unlift", "Lower Bay cart before clearing"),
              "undock": (3, "Undock", "Clear accepted    ·    Leaving Bay cart"),
              "charge": (0, "Dock to charge", "Navigation complete    ·    Aligning with charger"),
              "depart": (1, "Undock from charge", "Verify distance > 1.0 m before navigating")}
    phase = phases.get(state)
    enabled = not library and state not in ("off", "unconfirmed", "background")
    live = phase or state in ("live", "binding", "retry", "failed", "applying", "completed")
    running = phase or state in ("loop", "stopping", "retry", "applying", "points_hidden")
    show_points = state != "points_hidden"
    stopping = state == "stopping"
    selected = {0, 1, 3} if running or state in ("random", "failed", "completed") else set()
    focus = phase[0] if phase else 2 if stopping else 1
    active_point = phase[0] if phase else 1

    def label(x, y, value, color=ink, size=13, align="lm"):
        draw.text((x, y), value, fill=color, font=get_font(size), anchor=align)

    def rect(x, y, w, h, fill, stroke=None):
        draw.rectangle((x, y, x+w-1, y+h-1), fill=fill, outline=stroke)

    def button(x, y, w, value, fill=blue):
        rect(x, y, w, 36, fill)
        label(x+12, y+18, value, muted if fill == border else white)

    def library_header(y):
        rect(1116, y, 344, 1, border)
        label(1132, y+21, "Carriers & facilities", ink, 16)
        delta = 4 if library else -4
        draw.line((1426, y+21+delta, 1433, y+21-delta, 1440, y+21+delta), fill=ink, width=2)

    # A single world-to-canvas scale for the pose, legend and point data.
    points = [("Dock A", 592, 380), ("Pick B", 1010, 380), ("Pack C", 592, 517),
              ("Rack D", 951, 517), ("Gate E", 592, 659), ("Sort F", 950, 659)]
    coords = [f"{(x-820)/42+6:.2f}, {(618-y)/42+4:.2f}" for _, x, y in points]
    rect(542, 176, 548, 44, white)
    label(556, 188, "Live operations", ink, 14)
    label(556, 208, "2D   /   map · AGV-01   /   192.168.1.101:10081", muted, 12)
    rect(985, 180, 110, 35, white)
    label(1084, 199, "Imagery 0 on", muted, 12, "rm")
    rect(550, 707, 540, 34, "#f8f9fa")
    rect(564, 722, 84, 2, muted)
    label(658, 723, "2 m", muted, 12)
    label(1080, 723, "Global Map   /   M2     ·     Marker  +", muted, 12, "rm")
    if enabled and show_points:
        for i, (name, x, y) in enumerate(points):
            target = running and i == active_point
            hover = state == "hover" and i == 2
            color = purple if target else blue if i in selected else ink
            if target:
                draw.ellipse((x-13, y-13, x+13, y+13), outline=purple, width=3)
            draw.ellipse((x-7, y-7, x+7, y+7), fill=color, outline=white, width=2)
            left = x-111 if i == 1 else x+13
            if (state, i) in (("applying", 1), ("lift", 1), ("unlift", 3), ("undock", 3)):
                left = x-136
            if i == 0 and state in ("depart", "charge"):
                left = x+131
            if state == "dock" and i == 1:
                left = x-234
            rect(left, y-22, 95, 44, "#edf5ff" if i == focus else white,
                 blue if hover or i == focus else border)
            label(left+8, y-9, name, blue if hover else ink)
            label(left+8, y+9, coords[i], muted, 11)
            if hover:
                rect(left+8, y, 43, 1, blue)
                rect(left, y-56, 141, 28, ink)
                label(left+9, y-42, "Select Pack C", white, 12)
    if state == "failed":
        rect(540, 174, 560, 48, "#fff1f1")
        rect(540, 174, 4, 48, danger)
        label(556, 188, "Failed   /   Pick B   ·   Round 1 of 2   ·   Attempt 4 of 4", "#a2191f", 14)
        label(556, 208, "Timed out waiting for global CSpace    ·    VRS 9000", ink, 12)
    elif running or state in ("unconfirmed", "background"):
        rect(540, 174, 560, 48, "#fff1f1" if state == "unconfirmed" else "#f6f2ff")
        title = "AGV-01  /  Stop unconfirmed" if not enabled else (
            "Stopping Pick B   /   Next: Pack C" if stopping else "Loop   /   Pick B   /   Round 1 of 2")
        if state == "retry":
            title = "Pick B   /   Retry 2 of 3 in 2 s"
        if state == "applying":
            title = "Reached Pick B   /   Setting Bay cart"
        if state == "background":
            title = "Background   /   Pick B   /   Point 2 of 3   /   Round 1 of 2"
        if phase:
            title = f"{phase[1]}   /   {points[active_point][0]}   /   Round 1 of 2"
        label(556, 198, title, ink, 14)
        button(942, 180, 148, "Retry stop" if state == "unconfirmed" else "Stop navigation", danger)

    rect(1116, 174, 344, 760, white, border)
    label(1132, 196, "Robot State", ink, 15)
    label(1444, 196, "AGV-01", muted, 12, "rm")
    px, py = NAVIGATION_POSES.get(state, (820, 618))
    pose = f"{(px-820)/42+6:.2f}, {(618-py)/42+4:.2f}"
    label(1132, 225, f"Pose    {pose}, 1.57", muted)
    label(1444, 225, "0.05 s", muted, 12, "rm")
    rect(1116, 246, 344, 1, border)
    label(1132, 272, "Navigation control", ink, 16)
    if enabled:
        rect(1296, 261, 78, 22, "#fff1f1" if live else "#edf5ff")
        label(1335, 272, "Live robot" if live else "Simulation", ink, 12, "mm")
    label(1399, 272, "On" if enabled else "Off", muted, 12, "rm")
    draw.rounded_rectangle((1404, 261, 1444, 283), radius=11, fill="#198038" if enabled else "#8d8d8d")
    x = 1433 if enabled else 1415
    draw.ellipse((x-8, 264, x+8, 280), fill=white)
    if not enabled:
        y = 300
        if state == "background":
            label(1132, y+10, "Backend task   ·   Running", purple)
            y += 32
        if state == "unconfirmed":
            rect(1132, y, 312, 128, "#fff1f1")
            rect(1132, y, 4, 128, danger)
            label(1148, y+20, "AGV-01   /   Stop unconfirmed", "#a2191f", 14)
            label(1148, y+48, "Robot may still move. Check on site.")
            button(1148, y+74, 118, "Retry stop", danger)
            y += 144
        library_header(y)
        if library:
            draw_object_library(draw, state, label, rect, button)
            return
        y += 42
        for title, detail in [("Path Properties", "Global path    /    5 poses"),
                              ("Sensor Status", "IMU    /    Ready"), ("Other Robots", "1 visible"),
                              ("Topics / Stats", "slam_pose    /    20.0 Hz"), ("Markers", "Pivot    /    1")]:
            rect(1116, y, 344, 1, border)
            label(1132, y+24, title, ink, 15)
            label(1132, y+55, detail, muted)
            y += 92
        return

    label(1132, 302, f"Map points    {len(selected)} / 6 checked")
    label(1444, 302, "Refresh", blue, 13, "rm")
    label(1396, 326, "Show points on map", muted, 13, "rm")
    draw.rounded_rectangle((1404, 315, 1444, 337), radius=11,
                           fill="#198038" if show_points else "#6f6f6f")
    thumb = 1433 if show_points else 1415
    draw.ellipse((thumb-8, 318, thumb+8, 334), fill=white)
    rect(1132, 318, 16, 16, blue if selected else white, blue if selected else muted)
    if selected:
        if len(selected) == len(points):
            draw.line((1135, 326, 1139, 330, 1145, 322), fill=white, width=2)
        else:
            draw.line((1136, 326, 1144, 326), fill=white, width=2)
    label(1156, 326, "Select all")
    label(1145, 350, "Point", muted, 12)
    label(1293, 350, "Object on arrival", muted, 12)
    bindings = ["charger", "Bay cart", "None", "Empty", "Gate 02"]
    for i, (name, _, _) in enumerate(points[:5]):
        y = 366+40*i
        rect(1132, y, 312, 39, "#edf5ff" if focus == i else "#f4f4f4")
        if focus == i:
            rect(1132, y, 3, 39, blue)
        rect(1145, y+12, 16, 16, blue if i in selected else white, muted)
        if i in selected:
            draw.line((1148, y+20, 1152, y+24, 1158, y+16), fill=white, width=2)
        label(1173, y+11, name)
        label(1173, y+28, coords[i]+" m", muted, 11)
        if i == active_point and running:
            label(1222, y+11, "Target", purple, 11)
        rect(1293, y+4, 137, 32, white, blue if state == "binding" and i == 1 else border)
        label(1302, y+20, bindings[i], muted if bindings[i] == "None" else ink, 12)
        draw.line((1411, y+18, 1416, y+23, 1421, y+18), fill=ink, width=1)
    rect(1439, 366, 5, 166, "#8d8d8d")
    label(1132, 578, "Create task", ink, 14)
    label(1444, 578, "Next plan" if running else "From current pose", muted, 12, "rm")
    loop = phase or state in ("loop", "retry", "failed", "applying", "completed", "points_hidden")
    for i, mode in enumerate(["Point to point", "Loop", "Random"]):
        active = i == (1 if loop else 2 if state == "random" else 0)
        rect(1132+104*i, 596, 103, 32, "#393939" if active else "#e8e8e8")
        label(1184+104*i, 612, mode, white if active else ink, 12, "mm")
    if loop:
        label(1132, 654, "Rounds")
        rect(1189, 638, 85, 32, "#f4f4f4")
        label(1197, 654, "−    2    +")
    else:
        label(1132, 654, "3 points · once each" if state == "random" else "Target   "+points[focus][0])
    label(1296, 654, "Retries")
    rect(1358, 638, 86, 32, "#f4f4f4")
    label(1367, 654, "−    3    +")
    applying = state == "applying"
    label(1132, 685, "Stop cancels the next plan." if stopping else
          "Waiting for VRS to accept the carrier." if applying else
          "Starting will replace the current task." if running else
          "0 rounds = continuous   ·   3 retries per point" if loop else
          "Up to 4 attempts per point, including the first.", muted, 12)
    button(1132, 702, 312, "Start navigation", border if stopping or applying else blue)
    failed = state == "failed"
    waiting = state == "retry"
    status = {"stopping": "Stopping", "retry": "Retrying", "applying": "Setting carrier",
              "failed": "Failed", "completed": "Completed", "loop": "Running",
              "points_hidden": "Running"}.get(state, "Idle")
    if phase:
        status = phase[1]
    rect(1117, 750, 342, 139, "#fff1f1" if failed else "#fff8e1" if waiting else "#f4f4f4")
    label(1132, 768, "Current task", ink, 14)
    label(1444, 768, status, danger if failed else purple, 13, "rm")
    if running or failed:
        index = [0, 1, 3].index(active_point)+1
        label(1132, 792, f"Loop   /   {points[active_point][0]}   /   Point {index} of 3   /   Round 1 of 2")
        if phase:
            label(1132, 818, phase[2], muted, 12)
        elif failed or waiting:
            label(1132, 812, "Timed out waiting for global CSpace", ink, 13)
            label(1132, 832, "VRS 9000    ·    "+("Attempt 4 of 4" if failed else "Retry 2 of 3 in 2 s"), muted, 12)
            if failed:
                rect(1117, 750, 4, 139, danger)
                label(1132, 862, "View all 4 attempts   →", blue)
        else:
            label(1132, 818, "Waiting for confirmation before Pack C" if stopping else
                  "Arrived   ·   Bay cart   ·   Request sent" if applying else
                  "8.40 m remaining   ·   On arrival: Bay cart", muted, 12)
        if running:
            button(1132, 845, 312, "Stop and cancel replacement" if stopping else "Stop navigation", danger)
    elif state == "completed":
        label(1132, 793, "Loop   /   Rack D   /   Point 3 of 3   /   Round 2 of 2")
        label(1132, 818, "Clear carrier accepted by VRS", ink, 13)
        label(1132, 840, "Undock complete   ·   Check observed shape", muted, 12)
        label(1132, 865, "View carrier status   →", blue, 12)
    else:
        label(1132, 795, "No active task")
        label(1132, 819, "Visit each checked point once." if state == "random" else
              "Pick B   ·   Dock, lift and set Bay cart", muted, 12)
        button(1132, 845, 312, "Stop navigation", border)
    library_header(890)
    if state == "binding":
        rect(1157, 437, 278, 321, "#c6c6c6")
        rect(1153, 433, 278, 321, white, border)
        label(1166, 452, "Pick B    /    On arrival", ink, 14)
        for i, (name, kind) in enumerate([("None", "Keep current carrier"), ("Empty", "Unload or clear"),
                                          ("Bay cart", "Dock + Lift"), ("bbc", "Set carrier"),
                                          ("charger", "Charger"),
                                          ("Gate 02", "Gate"), ("Lift A", "Elevator"), ("Work area", "Other")]):
            y = 470 + i * 31
            rect(1154, y, 276, 30, "#edf5ff" if i == 2 else "#f4f4f4")
            label(1166, y+15, name, blue if i == 2 else ink)
            label(1418, y+15, kind, muted, 12, "rm")
        label(1166, 734, "Gate, elevator and other are labels only.", muted, 12)


def draw_object_library(draw, state, label, rect, button):
    ink, muted, blue, red = "#161616", "#525252", "#0f62fe", "#da1e28"
    border = "#d8dce0"
    pending, deleting = state == "pending", state == "delete"
    rect(1132, 347, 312, 89, "#fff8e1" if pending else "#edf5ff")
    rect(1132, 347, 3, 89, "#f1c21b" if pending else blue)
    label(1145, 364, "AGV-01   /   Live robot", ink, 13)
    label(1145, 384, "VRS    ·    Clear accepted" if pending else "VRS    ·    No recent request", muted, 12)
    label(1145, 403, "Pending sync on the next behavior." if pending else "Changes sync on the next behavior.", ink, 12)
    label(1145, 421, "Observed shape    ·    Bay cart" if pending else "Observed shape    ·    No carrier", muted, 12)
    rect(1132, 448, 157, 36, "#f4f4f4")
    label(1142, 466, "All types         ⌄")
    button(1297, 448, 147, "Add object    +")
    for x, name in [(1142, "Name"), (1237, "Type"), (1296, "Source"), (1371, "Actions")]:
        label(x, 506, name, muted, 12)
    selected = 0 if pending else 2
    objects = [("Empty", "Carrier"), ("cart", "Carrier"), ("Bay cart", "Carrier"),
               ("charger", "Charger"), ("Gate 02", "Gate"), ("Lift A", "Elevator"), ("Work area", "Other")]
    for i, (name, kind) in enumerate(objects):
        y = 523 + 34*i
        rect(1132, y, 312, 33, "#edf5ff" if i == selected else "#f4f4f4")
        if i == selected:
            rect(1132, y, 3, 33, blue)
        label(1142, y+16, name, blue if i == selected else ink, 13)
        label(1237, y+16, kind, muted, 12)
        cy = y + 16
        if i in (0, 1, 3):
            draw.arc((1317, cy-7, 1325, cy+1), 180, 360, fill=muted, width=1)
            draw.rectangle((1316, cy-2, 1326, cy+6), outline=muted)
        else:
            draw.ellipse((1318, cy-7, 1324, cy-1), outline="#6929c4")
            draw.arc((1315, cy+1, 1327, cy+12), 180, 360, fill="#6929c4")
            draw.polygon([(1390, cy+6), (1391, cy+2), (1400, cy-7), (1404, cy-3), (1395, cy+6)], outline=blue)
            draw.line((1398, cy-5, 1402, cy-1), fill=blue)
            color = "#a8a8a8" if i == 2 else red
            draw.line((1420, cy-5, 1434, cy-5), fill=color)
            draw.line((1425, cy-7, 1429, cy-7), fill=color)
            draw.rectangle((1422, cy-3, 1432, cy+7), outline=color)
            for tx in (1425, 1429):
                draw.line((tx, cy-1, tx, cy+5), fill=color)
        draw.ellipse((1355, cy-5, 1371, cy+5), outline=blue)
        draw.ellipse((1360, cy-3, 1366, cy+3), outline=blue)
    if deleting:
        rect(1132, 773, 312, 113, "#fff1f1")
        label(1144, 794, "Delete Lift A?", ink, 15)
        label(1144, 819, "Removed from the shared library.", muted, 12)
        button(1144, 839, 140, "Cancel", "#393939")
        button(1284, 839, 148, "Delete object", red)
    else:
        label(1132, 782, "Empty   /   Clear carrier" if pending else "Bay cart   /   Four-leg cart", ink, 13)
        label(1444, 782, "Built-in" if pending else "Custom", muted, 12, "rm")
        label(1132, 805, "Built-in objects cannot be deleted." if pending else
              "Linked to Pick B   ·   Unlink before deleting.", muted, 12)
        button(1132, 827, 152, "Set carrier", border if pending else blue)
        button(1292, 827, 152, "Clear carrier", "#393939")
        label(1132, 883, "Shared across all solutions", muted, 12)
    rect(1116, 897, 344, 1, border)
    label(1132, 916, "Path Properties", ink, 15)


def draw_object_dialog(img, state):
    invalid = state == "invalid"
    details = state == "details"
    img.paste(Image.blend(img, Image.new("RGB", img.size, "#161616"), 0.57))
    draw = ImageDraw.Draw(img)
    ink, muted, blue, red, teal = "#161616", "#525252", "#0f62fe", "#da1e28", "#007d79"

    def text_at(x, y, value, size=14, color=ink):
        draw.text((x, y), value, font=get_font(size), fill=color, anchor="lm")

    def field(x, y, width, height, lines, error=False):
        draw.rectangle((x, y, x+width, y+height), fill="white", outline=red if error else None, width=2)
        draw.line((x, y+height, x+width, y+height), fill=red if error else "#8d8d8d")
        for i, line in enumerate(lines):
            text_at(x+12, y+18+21*i, line, 13)

    if details:
        draw.rectangle((272, 169, 1212, 858), fill="#f4f4f4")
        text_at(296, 203, "Object details", 24)
        text_at(1177, 203, "×", 23, blue)
        text_at(296, 250, "cart", 18)
        text_at(350, 250, "Carrier · Built-in", 14, muted)
        draw.line((296, 272, 1188, 272), fill="#d8dce0")
        text_at(296, 302, "Perception · WKT")
        field(296, 319, 461, 148, [
            "MULTIPOLYGON(((-0.605 0.44,-0.605 0.49,-0.555",
            "0.49,-0.555 0.44,-0.605 0.44)),((0.555 0.44,0.555",
            "0.49,0.605 0.49,0.605 0.44,0.555 0.44)),((-0.605",
            "-0.49,-0.605 -0.44,-0.555 -0.44,-0.555 -0.49,-0.605",
            "-0.49)),((0.555 -0.49,0.555 -0.44,0.605 -0.44,0.605",
            "-0.49,0.555 -0.49)))"])
        text_at(296, 486, "Footprint · WKT")
        field(296, 503, 461, 64, ["POLYGON((0.6 0.49,0.6 -0.49,-0.6 -0.49,-0.6 0.49,",
                                "0.6 0.49))"])
        text_at(296, 590, "Type name")
        field(296, 607, 461, 40, ["cart"])
        text_at(296, 668, "Install point · WKT")
        field(296, 685, 461, 40, ["POINT(0.0 0.0)"])
        text_at(296, 745, "Kinematics · JSON")
        field(296, 762, 461, 34, ["Not provided"])
        text_at(778, 302, "Preview · Local coordinates (m)")
        draw.rectangle((778, 319, 1188, 722), fill="white")
        draw.rectangle((825, 362, 1141, 620), fill="#edf5ff")
        for j in range(-7, 8):
            draw.line((983+j*25, 338, 983+j*25, 650), fill="#e0e0e0")
        for j in range(-6, 7):
            draw.line((794, 491+j*25, 1172, 491+j*25), fill="#e0e0e0")
        draw.line((794, 491, 1172, 491), fill="#8d8d8d")
        draw.line((983, 338, 983, 650), fill="#8d8d8d")
        draw.rectangle((825, 362, 1141, 620), outline=blue, width=2)
        for x in (824, 1129):
            for y in (362, 607):
                draw.rectangle((x, y, x+13, y+13), fill="#6fd2cf", outline=teal, width=2)
        draw.ellipse((980, 488, 986, 494), fill=ink)
        text_at(1150, 480, "+X", 12)
        text_at(990, 348, "+Y", 12)
        text_at(796, 667, "■  Footprint", 13, blue)
        text_at(900, 667, "■  Perception", 13, teal)
        draw.ellipse((976, 484, 990, 498), outline="#8a3ffc", width=3)
        text_at(1015, 667, "●  Install point", 13, "#8a3ffc")
        text_at(796, 698, "Width 1.21 m · Height 0.98 m", 13, muted)
        draw.rectangle((272, 810, 1212, 858), fill="#393939")
        text_at(290, 834, "Done", 15, "white")
        return

    edit = state == "edit"
    draw.rectangle((268, 68, 1216, 892), fill="#f4f4f4")
    text_at(296, 107, "Edit object" if edit else "Add object", 25)
    text_at(1177, 107, "×", 26)
    text_at(296, 157, "Name *")
    text_at(778, 157, "Type *")
    field(296, 174, 453, 40, ["Empty" if invalid else "Bay trailer" if edit else "Assembly cart"], invalid)
    field(778, 174, 410, 40, ["Carrier"])
    text_at(296, 231, "Name already in use." if invalid else "Unique across all solutions.",
            12, red if invalid else muted)
    text_at(296, 261, "Type name *")
    text_at(778, 261, "Install point · WKT *")
    field(296, 278, 453, 40, ["trailer · Trailer" if edit else "cart · Four-leg cart"])
    field(778, 278, 410, 40, ["POINT (0 0)"])
    for x, y in [(1161, 194), (722, 298)]:
        draw.line((x-6, y-3, x, y+3, x+6, y-3), fill=ink, width=2)
    text_at(296, 350, "Perception · WKT (optional)")
    rings = []
    for x, y in [(-0.5, -0.4), (0.4, -0.4), (0.4, 0.3), (-0.5, 0.3)]:
        rings.append([(x, y), (x+.1, y), (x+.1, y+.1), (x, y+.1), (x, y)])
    lines = ["MULTIPOLYGON ("] + ["  (("+", ".join(f"{x:.1f} {y:.1f}" for x, y in ring)+"))"+(
        "," if i < 3 else ")") for i, ring in enumerate(rings)]
    if invalid:
        lines[-1] = "  ((-0.5 0.3, -0.4 0.3, -0.4 0.4)))"
    field(296, 368, 453, 112, [] if edit else lines, invalid)
    if invalid:
        text_at(296, 498, "Ring 4 must end at its starting point.", 12, red)
    text_at(296, 522, "Footprint · WKT *")
    field(296, 540, 453, 58, ["POLYGON((-0.435 0.385,-0.435 -0.385,-1.435 -0.385,",
                              "-1.435 0.385,-0.435 0.385))"] if edit else
          ["POLYGON ((-0.6 -0.5, 0.6 -0.5, 0.6 0.5,", "                   -0.6 0.5, -0.6 -0.5))"])
    text_at(296, 626, "Kinematics · JSON (optional)")
    if edit:
        text_at(625, 626, "Insert template", 13, muted)
    field(296, 644, 453, 115, ['{', '  "model": "1dof_uncontraint_trailer",',
            '  "pivotal_point": "POINT(-0.315 0.0)",',
            '  "rear_wheel_center": "POINT(-1.254 0.0)"', '}'] if edit else [])
    text_at(778, 350, "Live preview · Local coordinates (m)")
    draw.rectangle((778, 368, 1188, 759), fill="white")
    cx, cy, scale = (1141, 519, 220) if edit else (983, 519, 240)
    for i in range(-7, 5):
        if 800 < cx+48*i < 1166:
            draw.line((cx+48*i, 380, cx+48*i, 660), fill="#e0e0e0")
        if 376 < cy+48*i < 660:
            draw.line((802, cy+48*i, 1164, cy+48*i), fill="#e0e0e0")
    box = (825, 434, 1045, 604) if edit else (839, 399, 1127, 639)
    draw.rectangle(box, fill="#edf5ff", outline=blue, width=2)
    draw.line((802, cy, 1164, cy), fill="#8d8d8d")
    draw.line((cx, 380, cx, 660), fill="#8d8d8d")
    draw.ellipse((cx-7, cy-7, cx+7, cy+7), outline="#8a3ffc", width=3)
    draw.ellipse((cx-2, cy-2, cx+2, cy+2), fill=ink)
    text_at(1152, cy-14, "+X", 12, muted)
    text_at(cx+8, 389, "+Y", 12, muted)
    if not invalid and not edit:
        for ring in rings:
            draw.polygon([(round(cx+x*scale), round(cy-y*scale)) for x, y in ring], fill=teal)
    text_at(800, 686, "■  Footprint", 13, blue)
    text_at(909, 686, "■  Perception", 13, teal)
    text_at(1031, 686, "●  Install point", 13, "#8a3ffc")
    text_at(800, 725, "Width 1.00 m · Height 0.77 m" if edit else "Width 1.20 m · Height 1.00 m", 13, muted)
    text_at(296, 777, "Only the inner JSON object. Trailers need kinematics before use." if edit else
            "Enter a JSON object for reference. Only trailers use kinematics on the robot.", 12, muted)
    text_at(296, 807, "Changes apply to 2 linked points on future tasks." if edit else
            "Saving updates the shared library only.", 13, muted)
    for x, title, fill in [(268, "Cancel", "#393939"),
                           (742, "Save changes" if edit else "Save object", "#c6c6c6" if invalid else blue)]:
        draw.rectangle((x, 832, x+473, 892), fill=fill)
        text_at(x+26, 861, title, 16, muted if invalid and x == 742 else "white")


def page_robot_navigation():
    states = ("off", "hover", "loop", "stopping", "unconfirmed", "random", "live",
              "binding", "retry", "failed", "applying", "completed", "background",
              "dock", "lift", "unlift", "undock", "charge", "depart", "points_hidden")
    for group in (states, LIBRARY_STATES):
        for i, state in enumerate(group, 1):
            draw_robot_visualization_page(f"{i:02d}_{state}.png", "AGV-01", "192.168.1.101", 22,
                                          "M000000000001", "Direct", "CONNECTED", navigation=state)


def page_robot_visualization_direct_connected():
    img = draw_robot_visualization_page(
        "01_direct_connected.png", "AGV-01", "192.168.1.101", 22,
        "M000000000001", "Direct", "CONNECTED"
    )
    page_robot_imagery(img)


def page_robot_visualization_tunnel_connected():
    draw_robot_visualization_page(
        "02_tunnel_connected.png", "AGV-02", "192.168.1.102", 10053,
        "M000000000002", "SSH tunnel", "CONNECTED", local_port=10081
    )


def page_robot_visualization_tunnel_disconnected():
    draw_robot_visualization_page(
        "03_tunnel_disconnected.png", "AGV-02", "192.168.1.102", 10053,
        None, "SSH tunnel", "IDLE", local_port=49152
    )


def page_robot_visualization_mobile():
    width, height = 320, 568
    img = Image.new("RGB", (width, height), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    draw.rectangle((0, 0, width, 47), fill="#161616")
    draw.text((12, 14), "RobotOps Studio", fill="white", font=FONT_MD)
    draw.text((12, 61), "Site Alpha", fill="#161616", font=FONT_MD)
    draw_button(draw, (242, 53, 308, 84), "Switch", font=FONT_SM)
    draw_button(draw, (12, 91, 156, 127), "Robots", bg="#e0e0e0", font=FONT_SM)
    draw_button(draw, (164, 91, 308, 127), "Tasks", bg="white", font=FONT_SM)
    draw.rectangle((0, 132, width, 254), fill="white")
    draw.text((12, 142), "robot_visualization / AGV-02", fill="#161616", font=FONT_MD)
    draw.text((12, 167), "192.168.1.102 / SSH: 10053 / WS: 10081", fill="#525252", font=FONT_SM)
    draw.text((12, 188), "ThingId: M000000000002", fill="#525252", font=FONT_SM)
    draw_button(draw, (12, 208, 96, 251), "Panels", bg="#e8e8e8", font=FONT_SM)
    draw.text((302, 229), "Back to Robots   ←", fill="#0f62fe", font=FONT_MD, anchor="rm")
    draw.text((12, 272), "Live operations", fill="#161616", font=FONT_MD)
    draw.text((213, 274), "Read only", fill="#525252", font=FONT_SM)
    draw.rectangle((12, 304, 308, 548), fill="white", outline="#c6c6c6")
    for index, label in enumerate(("Fit", "Robot", "Follow", "Layers")):
        x = 18 + index * 72
        draw_button(draw, (x, 311, x + 63, 342), label, font=FONT_SM)
    for x in range(24, 306, 20):
        draw.line((x, 351, x, 520), fill="#e0e0e0")
    for y in range(351, 520, 20):
        draw.line((18, y, 302, y), fill="#e0e0e0")
    draw.line(((64, 493), (135, 461), (161, 423), (245, 391)), fill="#0f62fe", width=3)
    draw.polygon(((161, 412), (149, 434), (173, 434)), fill="#24a148")
    draw.text((20, 529), "SSH tunnel ready / WebSocket connected", fill="#525252", font=FONT_SM)
    path = os.path.join(ROBOT_VISUALIZATION_DIR, "04_mobile_connected.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")


def page_robot_power_confirm_modal():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_robots_list_view()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 350, 250, 500, 240
    draw.rectangle([mx, my, mx+mw, my+mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx+24, my+20), "Shutdown Robot", fill="#161616", font=FONT_LG)
    draw.text((mx+24, my+70), "Send a shutdown command to this robot?", fill="#525252", font=FONT_MD)
    draw.text((mx+24, my+100), "Alias:   AGV-01", fill="#161616", font=FONT_SM)
    draw.text((mx+24, my+124), "Address: 192.168.1.101:22", fill="#161616", font=FONT_SM)
    draw.text((mx+24, my+156), "The robot will power off immediately.", fill="#525252", font=FONT_SM)
    draw_button(draw, (mx+mw-220, my+mh-60, mx+mw-120, my+mh-28), "Cancel")
    draw_button(draw, (mx+mw-110, my+mh-60, mx+mw-24, my+mh-28), "Shutdown", bg="#fa4d56", fg="white")

    path = os.path.join(ROBOTS_DIR, "05_power_confirm_modal.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Robots / CSV Import & Export (sub-module of Robots)
# ---------------------------------------------------------------------------
def draw_robot_csv_base():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)

    draw_common_header(draw, W)
    draw_active_solution_bar(draw, W)
    draw_sidebar(draw, H, active_index=0)

    draw.text((260, 108), "Solutions > Customer A - Site Alpha > Robots", fill="#525252", font=FONT_SM)
    draw.text((260, 134), "Robots", fill="#161616", font=FONT_LG)
    draw_button(draw, (700, 126, 850, 158), "Download Template")
    draw_button(draw, (860, 126, 970, 158), "Import CSV", bg="#0f62fe", fg="white")
    draw_button(draw, (980, 126, 1100, 158), "Export CSV")

    draw_input(draw, (260, 180, 560, 214), placeholder="Search by alias, address, model or SN...")
    draw_button(draw, (580, 180, 700, 214), "Add Robot", bg="#0f62fe", fg="white")
    draw_button(draw, (880, 180, 946, 214), "Sort")
    draw_button(draw, (966, 180, 1026, 214), "Grid")
    draw_button(draw, (1036, 180, 1096, 214), "List", bg="#0f62fe", fg="white")

    y = 240
    draw.rectangle([260, y, 1160, y + 38], fill="#e0e0e0")
    columns = [("Alias", 278), ("IP", 430), ("Port", 610), ("Model", 700), ("GGR", 820), ("Actions", 1030)]
    for text, cx in columns:
        draw.text((cx, y + 10), text, fill="#161616", font=FONT_MD)

    rows = [
        ("AGV-01", "192.168.1.101", "22", "X100", "3.2.1"),
        ("AGV-02", "192.168.1.102", "2222", "X100", "3.2.1"),
        ("Robot-03", "robot-03.local", "22", "X200", ""),
    ]
    for i, (alias, ip, port, model, ggr) in enumerate(rows):
        y = 282 + i * 48
        draw.rectangle([260, y, 1160, y + 44], fill="white", outline="#e0e0e0", width=1)
        for text, cx in zip((alias, ip, port, model, ggr), (278, 430, 610, 700, 820)):
            draw.text((cx, y + 13), text, fill="#161616", font=FONT_SM)
        draw_button(draw, (1020, y + 7, 1090, y + 35), "Details", font=FONT_SM)
    return img, draw


def page_robot_csv_actions():
    img, draw = draw_robot_csv_base()
    draw.text((260, 454), "Export includes all robots in this solution.", fill="#525252", font=FONT_SM)
    draw.text((260, 476), "Search, sorting and selection do not change the export scope.", fill="#525252", font=FONT_SM)
    path = os.path.join(ROBOT_CSV_DIR, "01_robots_actions.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")


def draw_robot_csv_modal(title, height=560):
    img, draw = draw_robot_csv_base()
    W, H = img.size
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw = 280, 120, 680
    draw.rectangle([mx, my, mx + mw, my + height], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), title, fill="#161616", font=FONT_LG)
    return img, draw, mx, my, mw, height


def page_robot_csv_import_select():
    img, draw, mx, my, mw, mh = draw_robot_csv_modal("Import Robots")
    draw.text((mx + 24, my + 58), "Upload a CSV file to add robots to this solution.", fill="#525252", font=FONT_MD)
    draw.text((mx + 24, my + 84), "Required: Robot Name, IP. Optional: Port (defaults to 22).", fill="#525252", font=FONT_SM)
    draw.text((mx + 24, my + 106), "IP supports the existing IPv4 and mDNS address formats.", fill="#525252", font=FONT_SM)
    draw_button(draw, (mx + mw - 190, my + 54, mx + mw - 24, my + 86), "Download Template")

    dz = [mx + 24, my + 146, mx + mw - 24, my + 340]
    draw.rectangle(dz, fill="#f4f4f4", outline="#8d8d8d", width=2)
    draw.text((mx + 220, my + 174), "Drop a .csv file here", fill="#525252", font=FONT_MD)
    draw_button(draw, (mx + 260, my + 214, mx + 390, my + 248), "Browse files")
    draw.text((mx + 196, my + 264), "Example: AGV-01,192.168.1.101,22", fill="#8d8d8d", font=FONT_SM)

    draw.rectangle([mx + 24, my + 360, mx + mw - 24, my + 420], fill="#edf5ff", outline="#0f62fe", width=1)
    draw.text((mx + 40, my + 374), "robots.csv", fill="#161616", font=FONT_MD)
    draw.text((mx + 40, my + 396), "0.4 KiB", fill="#525252", font=FONT_SM)
    draw_button(draw, (mx + mw - 150, my + 374, mx + mw - 40, my + 404), "Change file", font=FONT_SM)

    draw_button(draw, (mx + mw - 220, my + mh - 60, mx + mw - 120, my + mh - 28), "Cancel")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Import", bg="#0f62fe", fg="white")
    path = os.path.join(ROBOT_CSV_DIR, "02_import_csv_select.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")


def page_robot_csv_import_result():
    img, draw, mx, my, mw, mh = draw_robot_csv_modal("Import Robots", height=540)
    draw.rectangle([mx + 24, my + 62, mx + mw - 24, my + 126], fill="#fff8e1", outline="#f1c21b", width=1)
    draw.text((mx + 40, my + 76), "Import completed", fill="#161616", font=FONT_MD)
    draw.text((mx + 40, my + 100), "2 imported, 2 skipped", fill="#8a3b00", font=FONT_MD)

    y = my + 154
    draw.rectangle([mx + 24, y, mx + mw - 24, y + 38], fill="#e0e0e0")
    draw.text((mx + 42, y + 10), "Row", fill="#161616", font=FONT_MD)
    draw.text((mx + 130, y + 10), "Reason", fill="#161616", font=FONT_MD)
    reasons = [
        ("3", "A robot with address 10.0.0.1:22 already exists."),
        ("5", "Port must be an integer between 1 and 65535."),
    ]
    for i, (row, reason) in enumerate(reasons):
        y = my + 196 + i * 58
        draw.rectangle([mx + 24, y, mx + mw - 24, y + 54], fill="white", outline="#e0e0e0", width=1)
        draw.text((mx + 42, y + 18), row, fill="#161616", font=FONT_SM)
        draw.text((mx + 130, y + 18), reason, fill="#525252", font=FONT_SM)

    draw.text((mx + 24, my + 330), "Valid rows were added. Existing robots were not changed.", fill="#525252", font=FONT_SM)
    draw_button(draw, (mx + mw - 250, my + mh - 60, mx + mw - 120, my + mh - 28), "Import another")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Close", bg="#0f62fe", fg="white")
    path = os.path.join(ROBOT_CSV_DIR, "03_import_csv_result.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")


def page_robot_csv_export():
    img, draw = draw_robot_csv_base()
    draw.rectangle([730, 500, 1140, 590], fill="#161616", outline="#393939", width=1)
    draw.text((752, 518), "Export complete", fill="white", font=FONT_MD)
    draw.text((752, 546), "Robot list exported.", fill="#c6c6c6", font=FONT_SM)
    draw.text((752, 568), "robots-customer-a-2026-12-10T04-33-36-000Z.csv", fill="#78a9ff", font=FONT_SM)
    path = os.path.join(ROBOT_CSV_DIR, "04_export_csv.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Artifact Management: 01 — Artifact Manager
# ---------------------------------------------------------------------------
def page_artifact_manager():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)

    draw_common_header(draw, W)
    draw_active_solution_bar(draw, W)

    draw.text((40, 120), "Artifact Manager", fill="#161616", font=FONT_LG)
    draw.text((40, 150), "Global binary artifacts shared across all solutions.", fill="#525252", font=FONT_MD)
    draw_input(draw, (40, 190, 400, 224), placeholder="Search artifacts...")
    draw_button(draw, (W-200, 190, W-40, 224), "Upload artifact", bg="#0f62fe", fg="white")

    y = 260
    draw.rectangle([40, y, W-40, y+36], fill="#e0e0e0")
    for text, cx in [("Name", 60), ("Type", 300), ("Size", 450), ("Checksum", 580), ("Created", 780), ("Actions", 980)]:
        draw.text((cx, y+8), text, fill="#161616", font=FONT_MD)

    for i, (name, typ, size, checksum, created) in enumerate([
        ("firmware_v1.2.3.bin", "Firmware", "12.5 MB", "a1b2c3...", "2026-05-27"),
        ("map_floor_2.zip", "Map", "45.2 MB", "d4e5f6...", "2026-05-26"),
    ]):
        y = 300 + i*44
        fill = "white" if i % 2 == 0 else "#fafafa"
        draw.rectangle([40, y, W-40, y+40], fill=fill, outline="#e0e0e0", width=1)
        draw.text((60, y+10), name, fill="#161616", font=FONT_SM)
        draw.text((300, y+10), typ, fill="#525252", font=FONT_SM)
        draw.text((450, y+10), size, fill="#525252", font=FONT_SM)
        draw.text((580, y+10), checksum, fill="#525252", font=FONT_SM)
        draw.text((780, y+10), created, fill="#525252", font=FONT_SM)
        draw_button(draw, (980, y+6, 1050, y+34), "Details")
        draw_button(draw, (1060, y+6, 1120, y+34), "Delete", bg="#fa4d56", fg="white")

    path = os.path.join(ARTIFACT_DIR, "01_artifact_manager.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Artifact Management: 02 — Artifact Selector Modal
# ---------------------------------------------------------------------------
def page_artifact_selector():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_main_workspace()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 200, 120, 800, 560
    draw.rectangle([mx, my, mx+mw, my+mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx+24, my+20), "Select Artifact", fill="#161616", font=FONT_LG)
    draw_input(draw, (mx+24, my+70, mx+400, my+104), placeholder="Search artifacts...")
    draw_button(draw, (mx+mw-120, my+70, mx+mw-24, my+104), "Confirm", bg="#0f62fe", fg="white")

    y = my + 130
    draw.rectangle([mx+24, y, mx+mw-24, y+36], fill="#e0e0e0")
    for text, cx in [("Name", mx+40), ("Type", mx+300), ("Size", mx+450), ("Created", mx+580)]:
        draw.text((cx, y+8), text, fill="#161616", font=FONT_MD)

    for i, (name, typ, size, created) in enumerate([
        ("firmware_v1.2.3.bin", "Firmware", "12.5 MB", "2026-05-27"),
        ("map_floor_2.zip", "Map", "45.2 MB", "2026-05-26"),
    ]):
        y = my + 170 + i*44
        fill = "white" if i % 2 == 0 else "#fafafa"
        draw.rectangle([mx+24, y, mx+mw-24, y+40], fill=fill, outline="#e0e0e0", width=1)
        draw.text((mx+40, y+10), name, fill="#161616", font=FONT_SM)
        draw.text((mx+300, y+10), typ, fill="#525252", font=FONT_SM)
        draw.text((mx+450, y+10), size, fill="#525252", font=FONT_SM)
        draw.text((mx+580, y+10), created, fill="#525252", font=FONT_SM)

    path = os.path.join(ARTIFACT_DIR, "02_artifact_selector.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Artifact Management: 03 — Artifact Detail Modal
# ---------------------------------------------------------------------------
def page_artifact_detail():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_main_workspace()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 180, 600, 440
    draw.rectangle([mx, my, mx+mw, my+mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx+24, my+20), "Artifact Details", fill="#161616", font=FONT_LG)

    fields = [
        ("ID", "artifact-001"),
        ("File Name", "firmware_v1.2.3.bin"),
        ("Content Type", "application/octet-stream"),
        ("Size", "12.5 MB"),
        ("Checksum (SHA-256)", "a1b2c3d4e5f6..."),
        ("Created", "2026-05-27T10:30:00Z"),
        ("Reference Count", "3"),
    ]
    for i, (label, value) in enumerate(fields):
        y = my + 80 + i*40
        draw.text((mx+24, y), label + ":", fill="#525252", font=FONT_MD)
        draw.text((mx+220, y), value, fill="#161616", font=FONT_MD)

    draw_button(draw, (mx+mw-220, my+mh-60, mx+mw-120, my+mh-28), "Close")
    draw_button(draw, (mx+mw-110, my+mh-60, mx+mw-24, my+mh-28), "Download", bg="#0f62fe", fg="white")

    path = os.path.join(ARTIFACT_DIR, "03_artifact_detail.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Artifact Management: 04 — Delete Artifact Confirm Modal
# ---------------------------------------------------------------------------
def page_delete_artifact_modal():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_main_workspace()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 350, 250, 500, 220
    draw.rectangle([mx, my, mx+mw, my+mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx+24, my+20), "Delete Artifact", fill="#161616", font=FONT_LG)
    draw.text((mx+24, my+70), "This action cannot be undone.", fill="#525252", font=FONT_MD)
    draw.text((mx+24, my+100), "The artifact file will be permanently removed.", fill="#525252", font=FONT_MD)
    draw_button(draw, (mx+mw-220, my+mh-60, mx+mw-120, my+mh-28), "Cancel")
    draw_button(draw, (mx+mw-110, my+mh-60, mx+mw-24, my+mh-28), "Delete", bg="#fa4d56", fg="white")

    path = os.path.join(ARTIFACT_DIR, "04_delete_confirm.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Helpers for Tasks
# ---------------------------------------------------------------------------

def draw_state_tag(draw, bbox, state):
    colors = {
        "RUNNING": ("#0f62fe", "white"),
        "PAUSED": ("#f1c21b", "#161616"),
        "COMPLETED": ("#24a148", "white"),
        "FAILED": ("#fa4d56", "white"),
        "STOPPED": ("#8d8d8d", "white"),
        "PENDING": ("#e0e0e0", "#525252"),
    }
    bg, fg = colors.get(state, ("#e0e0e0", "#161616"))
    x1, y1, x2, y2 = bbox
    draw.rounded_rectangle(bbox, radius=4, fill=bg)
    tw = len(state) * 7 + 4
    draw.text(((x1 + x2 - tw) // 2, (y1 + y2 - 14) // 2), state, fill=fg, font=FONT_SM)

def draw_step_indicator(draw, mx, my, steps, current_step):
    total_w = len(steps) * 120
    start_x = mx + (600 - total_w) // 2
    for i, step in enumerate(steps):
        x = start_x + i * 120
        color = "#0f62fe" if i + 1 <= current_step else "#c6c6c6"
        draw.ellipse([x, my, x + 24, my + 24], fill=color)
        draw.text((x + 8, my + 5), str(i + 1), fill="white", font=FONT_SM)
        draw.text((x + 30, my + 5), step, fill="#161616" if i + 1 <= current_step else "#8d8d8d", font=FONT_SM)
        if i < len(steps) - 1:
            draw.line([(x + 100, my + 12), (x + 120, my + 12)], fill="#c6c6c6", width=2)

# ---------------------------------------------------------------------------
# Tasks: 01 — Task List
# ---------------------------------------------------------------------------
def page_tasks_list():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)

    draw_common_header(draw, W)
    draw_active_solution_bar(draw, W)
    draw_sidebar(draw, H, active_index=1)

    draw.text((260, 116), "<  Solutions", fill="#0f62fe", font=FONT_MD)
    draw.text((260, 140), "Tasks", fill="#161616", font=FONT_LG)

    draw_input(draw, (260, 180, 520, 214), placeholder="Search by robot alias or task name...")
    draw_button(draw, (540, 180, 680, 214), "Create Task", bg="#0f62fe", fg="white")
    draw_button(draw, (W - 280, 180, W - 180, 214), "< Prev")
    draw.text((W - 170, 188), "Page 1 of 3", fill="#161616", font=FONT_MD)
    draw_button(draw, (W - 120, 180, W - 40, 214), "Next >")

    # Batch action toolbar (shown when rows are selected)
    draw.rectangle([260, 224, W - 40, 260], fill="#e8e8e8", outline="#c6c6c6", width=1)
    draw.text((270, 232), "2 selected", fill="#161616", font=FONT_MD)
    draw_button(draw, (380, 228, 460, 256), "Batch Pause")
    draw_button(draw, (470, 228, 560, 256), "Batch Resume")
    draw_button(draw, (570, 228, 650, 256), "Batch Stop")
    draw_button(draw, (660, 228, 750, 256), "Batch Delete", bg="#fa4d56", fg="white")

    y = 270
    draw.rectangle([260, y, W - 40, y + 36], fill="#e0e0e0")
    cols = [
        ("", 270),
        ("Robot Aliases", 320),
        ("Task Name", 500),
        ("State", 640),
        ("Result", 740),
        ("Elapsed", 840),
        ("Actions", 940),
    ]
    for text, cx in cols:
        draw.text((cx, y + 8), text, fill="#161616", font=FONT_MD)

    rows = [
        (True, "AGV-01, AGV-02", "Upgrade BUP", "RUNNING", "In progress", "00:05:32"),
        (True, "AGV-03", "Movebase Disk Cleanup", "PAUSED", "Paused", "00:12:45"),
        (False, "AGV-04", "Upgrade BUP", "COMPLETED", "Success", "00:08:10"),
        (False, "AGV-05", "Upgrade Movebase", "FAILED", "Failed", "00:03:22"),
        (False, "AGV-01", "Upgrade BUP", "STOPPED", "Stopped", "00:01:05"),
        (False, "AGV-06", "Upgrade BUP", "PENDING", "Pending", "00:00:00"),
    ]
    for i, (checked, aliases, name, state, result, elapsed) in enumerate(rows):
        y = 310 + i * 44
        fill = "white" if i % 2 == 0 else "#fafafa"
        draw.rectangle([260, y, W - 40, y + 40], fill=fill, outline="#e0e0e0", width=1)
        cb_x, cb_y = 270, y + 10
        draw.rectangle([cb_x, cb_y, cb_x + 16, cb_y + 16], outline="#555", width=1)
        if checked:
            draw.line([(cb_x + 3, cb_y + 8), (cb_x + 7, cb_y + 12), (cb_x + 13, cb_y + 4)], fill="#0f62fe", width=2)
        draw.text((320, y + 10), aliases, fill="#161616", font=FONT_SM)
        draw.text((500, y + 10), name, fill="#161616", font=FONT_SM)
        draw_state_tag(draw, (640, y + 8, 640 + 80, y + 32), state)
        draw.text((740, y + 10), result, fill="#525252", font=FONT_SM)
        draw.text((840, y + 10), elapsed, fill="#525252", font=FONT_SM)

        if state == "RUNNING":
            draw_button(draw, (940, y + 6, 1000, y + 34), "Pause")
            draw_button(draw, (1010, y + 6, 1060, y + 34), "Stop")
            draw_button(draw, (1070, y + 6, 1140, y + 34), "Delete", bg="#fa4d56", fg="white")
        elif state == "PAUSED":
            draw_button(draw, (940, y + 6, 1000, y + 34), "Resume")
            draw_button(draw, (1010, y + 6, 1060, y + 34), "Stop")
            draw_button(draw, (1070, y + 6, 1140, y + 34), "Delete", bg="#fa4d56", fg="white")
        elif state == "PENDING":
            draw_button(draw, (940, y + 6, 1000, y + 34), "Retry", bg="#0f62fe", fg="white")
            draw_button(draw, (1010, y + 6, 1060, y + 34), "Stop")
            draw_button(draw, (1070, y + 6, 1140, y + 34), "Delete", bg="#fa4d56", fg="white")
        else:
            draw_button(draw, (940, y + 6, 1000, y + 34), "Retry", bg="#0f62fe", fg="white")
            draw_button(draw, (1010, y + 6, 1080, y + 34), "Delete", bg="#fa4d56", fg="white")

    path = os.path.join(TASKS_DIR, "01_task_list.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Tasks: 02 — Create Task Step 1: Select Task Type
# ---------------------------------------------------------------------------
def page_create_task_step1():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 1)

    draw.text((mx + 24, my + 110), "Step 1: Select Task Type", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 130), "The task type determines robot selection mode and parameters.", fill="#525252", font=FONT_SM)
    draw_input(draw, (mx + 24, my + 158, mx + mw - 24, my + 192), placeholder="Search task types...")

    types = [
        ("Upgrade BUP", "Upgrade the BUP firmware on selected robots.", "Multiple robots"),
        ("Movebase Disk Cleanup", "Clean residual disk files after Alpha2 Movebase upgrades.", "Multiple robots"),
        ("Upgrade Movebase", "Upgrade the Movebase software on selected robots.", "Single robot"),
    ]
    for i, (name, desc, mode_label) in enumerate(types):
        y = my + 208 + i * 100
        draw.rectangle([mx + 24, y, mx + mw - 24, y + 80], fill="white", outline="#c6c6c6", width=2 if i == 0 else 1)
        if i == 0:
            draw.ellipse([mx + 40, y + 28, mx + 56, y + 44], fill="#0f62fe")
        else:
            draw.ellipse([mx + 40, y + 28, mx + 56, y + 44], outline="#8d8d8d", width=1)
        draw.text((mx + 70, y + 14), name, fill="#161616", font=FONT_MD)
        draw.text((mx + 70, y + 36), desc, fill="#525252", font=FONT_SM)
        draw.text((mx + 70, y + 56), f"Robot selection: {mode_label}", fill="#8d8d8d", font=FONT_SM)

    draw_button(draw, (mx + mw - 220, my + mh - 60, mx + mw - 120, my + mh - 28), "Cancel")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")

    path = os.path.join(TASKS_DIR, "02_create_task_step1.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Tasks: 03 — Create Task Step 2: Select Robots
# ---------------------------------------------------------------------------
def page_create_task_step2():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 2)

    draw.text((mx + 24, my + 110), "Step 2: Select Robots", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 130), "Task type: Upgrade BUP (Multiple robots)", fill="#525252", font=FONT_SM)
    draw_input(draw, (mx + 24, my + 158, mx + mw - 140, my + 192), placeholder="Search robots...")
    draw_button(draw, (mx + mw - 130, my + 158, mx + mw - 24, my + 192), "Sort")

    y = my + 208
    draw.rectangle([mx + 24, y, mx + mw - 24, y + 36], fill="#e0e0e0")
    for text, cx in [("", mx + 40), ("Alias", mx + 80), ("Address", mx + 220), ("Model", mx + 380)]:
        draw.text((cx, y + 8), text, fill="#161616", font=FONT_MD)
    # Select All checkbox in header
    cb_x, cb_y = mx + 40, y + 8
    draw.rectangle([cb_x, cb_y, cb_x + 16, cb_y + 16], outline="#555", width=1)
    draw.line([(cb_x + 3, cb_y + 8), (cb_x + 7, cb_y + 12), (cb_x + 13, cb_y + 4)], fill="#0f62fe", width=2)
    draw.text((cb_x + 20, cb_y - 2), "Select All", fill="#161616", font=FONT_SM)

    robots = [
        (True, "AGV-01", "192.168.1.101:22", "X100"),
        (False, "AGV-02", "192.168.1.102:22", "X100"),
        (True, "AGV-03", "robot-03.local:22", "X200"),
        (False, "AGV-04", "192.168.1.104:22", "X100"),
    ]
    for i, (checked, alias, address, model) in enumerate(robots):
        y = my + 248 + i * 44
        fill = "white" if i % 2 == 0 else "#fafafa"
        draw.rectangle([mx + 24, y, mx + mw - 24, y + 40], fill=fill, outline="#e0e0e0", width=1)
        cb_x, cb_y = mx + 40, y + 10
        draw.rectangle([cb_x, cb_y, cb_x + 16, cb_y + 16], outline="#555", width=1)
        if checked:
            draw.line([(cb_x + 3, cb_y + 8), (cb_x + 7, cb_y + 12), (cb_x + 13, cb_y + 4)], fill="#0f62fe", width=2)
        draw.text((mx + 80, y + 10), alias, fill="#161616", font=FONT_SM)
        draw.text((mx + 220, y + 10), address, fill="#525252", font=FONT_SM)
        draw.text((mx + 380, y + 10), model, fill="#525252", font=FONT_SM)

    draw.text((mx + 24, my + mh - 80), "2 robots selected", fill="#525252", font=FONT_SM)
    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")

    path = os.path.join(TASKS_DIR, "03_create_task_step2.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Tasks: 04 — Create Task Step 3: Configure Parameters
# ---------------------------------------------------------------------------
def page_create_task_step3():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 3)

    draw.text((mx + 24, my + 110), "Step 3: Configure Parameters", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 132), "Task: Movebase Disk Cleanup", fill="#525252", font=FONT_SM)
    draw.text((mx + 24, my + 148), "Parameters are rendered dynamically based on task type.", fill="#8d8d8d", font=FONT_SM)

    y = my + 190
    draw.rectangle([mx + 24, y, mx + mw - 24, y + 150], fill="white", outline="#e0e0e0", width=1)
    draw.text((mx + 44, y + 22), "Cleanup scope", fill="#161616", font=FONT_MD)
    draw.text((mx + 44, y + 50), "Always cleans L4T OTA residue, recovery APK/DEB packages,", fill="#525252", font=FONT_SM)
    draw.text((mx + 44, y + 70), "legacy vendor libraries, and bootstrapper temporary files.", fill="#525252", font=FONT_SM)
    cb_x, cb_y = mx + 44, y + 104
    draw.rectangle([cb_x, cb_y, cb_x + 16, cb_y + 16], outline="#555", width=1)
    draw.text((cb_x + 26, cb_y - 2), "Clean /home/developer and /home/factory", fill="#161616", font=FONT_SM)
    draw.text((cb_x + 26, cb_y + 18), "Disabled by default; enable only after confirming user-generated files can be removed.", fill="#8d8d8d", font=FONT_SM)

    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")

    path = os.path.join(TASKS_DIR, "04_create_task_step3.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Tasks: 05 — Create Task Step 4: Confirm and Create
# ---------------------------------------------------------------------------
def page_create_task_step4():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 4)

    draw.text((mx + 24, my + 110), "Step 4: Confirm", fill="#161616", font=FONT_MD)

    fields = [
        ("Task Type", "Movebase Disk Cleanup"),
        ("Target Robots", "AGV-01, AGV-03"),
        ("Clean user homes", "No"),
    ]
    fy = my + 160
    for label, value in fields:
        draw.text((mx + 24, fy), label + ":", fill="#525252", font=FONT_MD)
        draw.text((mx + 220, fy), value, fill="#161616", font=FONT_MD)
        fy += 40

    draw.text((mx + 24, fy + 10), "Are you sure you want to create this task?", fill="#161616", font=FONT_MD)

    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Create", bg="#0f62fe", fg="white")

    path = os.path.join(TASKS_DIR, "05_create_task_step4.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Tasks: 07 — Deploy AppletEngine Config Step 3 (Params)
# ---------------------------------------------------------------------------
def page_deploy_applet_engine_config_step3():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 3)

    draw.text((mx + 24, my + 110), "Step 3: Configure Parameters", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 132), "Task: Deploy AppletEngine Config", fill="#525252", font=FONT_SM)
    draw.text((mx + 24, my + 148), "Select the AppletEngine config zip artifact to deploy to /opt/cosmos/bin/applet-engine.", fill="#8d8d8d", font=FONT_SM)

    y = my + 190
    draw.rectangle([mx + 24, y, mx + mw - 24, y + 200], fill="white", outline="#e0e0e0", width=1)
    draw.text((mx + 44, y + 22), "AppletEngine config package", fill="#161616", font=FONT_MD)
    draw_input(draw, (mx + 44, y + 50, mx + mw - 44, y + 78), placeholder="Search artifacts...")
    list_y = y + 92
    rows = [
        ("ae_config_v1.0.zip", "12.4 MB", True),
        ("ae_config_v1.1.zip", "13.1 MB", False),
        ("ae_config_test.zip", "  9.8 MB", False),
    ]
    for name, size, selected in rows:
        bg = "#e5f0ff" if selected else "white"
        draw.rectangle([mx + 44, list_y, mx + mw - 44, list_y + 28], fill=bg, outline="#e0e0e0", width=1)
        draw.text((mx + 56, list_y + 6), name, fill="#161616", font=FONT_SM)
        draw.text((mx + mw - 110, list_y + 6), size, fill="#525252", font=FONT_SM)
        list_y += 30

    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")

    path = os.path.join(TASKS_DIR, "07_deploy_applet_engine_config_step3_params.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Tasks: 08 — Set Charging Thresholds Step 3 (Params)
# ---------------------------------------------------------------------------
def page_set_thresholds_step3_params():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 3)

    draw.text((mx + 24, my + 110), "Step 3: Configure Parameters", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 132), "Task: Set Charging Thresholds", fill="#525252", font=FONT_SM)
    draw.text((mx + 24, my + 148), "All four thresholds are required, 0-100, strictly increasing: T2 < T1 < T3 < T4.", fill="#8d8d8d", font=FONT_SM)

    rows = [
        ("Threshold 1 — Request Charging (%)", "Ask the cloud to charge; start after 30s without reply."),
        ("Threshold 2 — Battery Too Low (%)", "Finish the current order, then charge immediately."),
        ("Threshold 3 — Charging Sufficient (%)", "Request to stop charging and resume work."),
        ("Threshold 4 — Fully Charged (%)", "Stop charging."),
    ]
    px1, px2 = mx + 24, mx + mw - 24
    py1 = my + 182
    row_h = 62
    py2 = py1 + row_h * len(rows)
    draw.rectangle([px1, py1, px2, py2], fill="white", outline="#e0e0e0", width=1)
    for i, (label, desc) in enumerate(rows):
        ry = py1 + i * row_h
        draw.text((px1 + 20, ry + 10), label, fill="#161616", font=FONT_SM)
        draw.text((px1 + 20, ry + 30), desc, fill="#8d8d8d", font=FONT_SM)
        draw_input(draw, (px2 - 150, ry + 14, px2 - 20, ry + 46), placeholder="0-100")

    # Validation error example + disabled Next
    draw.text((px1, py2 + 18), "Thresholds must satisfy T2 < T1 < T3 < T4 (no equal values).", fill="#da1e28", font=FONT_SM)
    draw.text((px1, py2 + 38), "Fix the values above to continue.", fill="#da1e28", font=FONT_SM)

    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#e0e0e0", fg="#8d8d8d")

    path = os.path.join(TASKS_DIR, "08_set_thresholds_step3_params.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Tasks: 09 — Configure Robot Network Step 3 (Params)
# ---------------------------------------------------------------------------
def page_configure_robot_network_step3_params():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 260, 90, 680, 620
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 3)

    draw.text((mx + 24, my + 110), "Step 3: Configure Parameters", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 132), "Task: Configure Robot Network", fill="#525252", font=FONT_SM)
    draw.text((mx + 24, my + 148), "Choose the SSID security type, then enter the SSID and required credentials.", fill="#8d8d8d", font=FONT_SM)

    fields = [
        ("Security Type *", "WPA/WPA2-Enterprise (PEAP)  ▾"),
        ("SSID *", "CorpWiFi"),
        ("Username *", "ops@example.com"),
        ("Password *", "••••••••••••"),
    ]
    px1, px2 = mx + 24, mx + mw - 24
    py = my + 186
    for label, value in fields:
        draw.text((px1, py), label, fill="#161616", font=FONT_SM)
        draw_input(draw, (px1, py + 22, px2, py + 58), placeholder="")
        draw.text((px1 + 12, py + 33), value, fill="#161616", font=FONT_SM)
        py += 84

    draw.text((px1, py + 2), "Username and Password are shown only for WPA/WPA2-Enterprise (PEAP).", fill="#8d8d8d", font=FONT_SM)
    draw.text((px1, py + 22), "WPA/WPA2-Personal and WPA3-Personal require only Password; Open requires only SSID.", fill="#8d8d8d", font=FONT_SM)

    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")

    path = os.path.join(TASKS_DIR, "09_configure_robot_network_step3_params.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Tasks: 06 — Delete Task Confirm Modal
# ---------------------------------------------------------------------------
def page_delete_task_confirm():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 350, 250, 500, 220
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Delete Task", fill="#161616", font=FONT_LG)
    draw.text((mx + 24, my + 70), "This action cannot be undone.", fill="#525252", font=FONT_MD)
    draw.text((mx + 24, my + 100), "The task record will be permanently removed.", fill="#525252", font=FONT_MD)
    draw_button(draw, (mx + mw - 220, my + mh - 60, mx + mw - 120, my + mh - 28), "Cancel")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Delete", bg="#fa4d56", fg="white")

    path = os.path.join(TASKS_DIR, "06_delete_task_confirm.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# System Logs: 01 — Main View (file list + query toolbar + entry table)
# ---------------------------------------------------------------------------
def page_system_logs_main():
    W, H = 1400, 900
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)

    draw_common_header(draw, W, active="system-logs")

    # Page title
    draw.text((40, 80), "System Logs", fill="#161616", font=FONT_LG)
    draw.text((40, 110), "Backend service runtime logs (read-only view of pino-roll output)",
              fill="#525252", font=FONT_SM)

    # Left panel: log files
    panel_x1, panel_y1 = 20, 150
    panel_x2, panel_y2 = 380, H - 20
    draw.rectangle([panel_x1, panel_y1, panel_x2, panel_y2], fill="white", outline="#e0e0e0", width=1)
    draw.text((panel_x1 + 16, panel_y1 + 12), "Log Files", fill="#161616", font=FONT_MD)

    files = [
        ("app.3.log", "412 MB", "12:45:02", True),
        ("app.2.log", "500 MB", "10:32:11", False),
        ("app.1.log", "500 MB", "08:11:50", False),
    ]
    fy = panel_y1 + 48
    for name, size, mtime, active in files:
        draw.rectangle([panel_x1 + 8, fy, panel_x2 - 8, fy + 76],
                       fill="#fafafa", outline="#e0e0e0", width=1)
        draw.text((panel_x1 + 20, fy + 10), name, fill="#0f62fe", font=FONT_MD)
        if active:
            draw.rounded_rectangle([panel_x1 + 130, fy + 10, panel_x1 + 200, fy + 28],
                                   radius=4, fill="#42be65")
            draw.text((panel_x1 + 138, fy + 12), "ACTIVE", fill="white", font=FONT_SM)
        draw.text((panel_x1 + 20, fy + 36), f"{size}  ·  modified {mtime}",
                  fill="#525252", font=FONT_SM)
        draw_button(draw, (panel_x2 - 100, fy + 40, panel_x2 - 16, fy + 68), "Download")
        fy += 88

    # Right panel: toolbar + entry table
    tool_x1, tool_y1 = 400, 150
    tool_x2 = W - 20
    draw.rectangle([tool_x1, tool_y1, tool_x2, tool_y1 + 110], fill="white", outline="#e0e0e0", width=1)

    # Time range
    draw.text((tool_x1 + 16, tool_y1 + 12), "Time range", fill="#161616", font=FONT_SM)
    draw_input(draw, (tool_x1 + 16, tool_y1 + 32, tool_x1 + 260, tool_y1 + 60),
               placeholder="Last 30 minutes  ▾")
    draw_input(draw, (tool_x1 + 268, tool_y1 + 32, tool_x1 + 460, tool_y1 + 60),
               placeholder="2026-06-07 12:15:02")
    draw.text((tool_x1 + 466, tool_y1 + 38), "→", fill="#525252", font=FONT_MD)
    draw_input(draw, (tool_x1 + 484, tool_y1 + 32, tool_x1 + 676, tool_y1 + 60),
               placeholder="2026-06-07 12:45:02")

    # Levels & modules
    draw.text((tool_x1 + 16, tool_y1 + 70), "Levels", fill="#161616", font=FONT_SM)
    draw_input(draw, (tool_x1 + 16, tool_y1 + 86, tool_x1 + 260, tool_y1 + 108),
               placeholder="info, warn, error  ▾")

    draw.text((tool_x1 + 268, tool_y1 + 70), "Modules", fill="#161616", font=FONT_SM)
    draw_input(draw, (tool_x1 + 268, tool_y1 + 86, tool_x1 + 560, tool_y1 + 108),
               placeholder="All modules  ▾")

    draw.text((tool_x1 + 568, tool_y1 + 70), "Search msg", fill="#161616", font=FONT_SM)
    draw_input(draw, (tool_x1 + 568, tool_y1 + 86, tool_x1 + 820, tool_y1 + 108),
               placeholder="keyword...")

    # Download zip button (top-right of toolbar)
    draw_button(draw, (tool_x2 - 200, tool_y1 + 16, tool_x2 - 16, tool_y1 + 50),
                "↓ Download zip", bg="#0f62fe", fg="white")
    draw_button(draw, (tool_x2 - 200, tool_y1 + 58, tool_x2 - 16, tool_y1 + 92),
                "Refresh")

    # Entry table
    table_y1 = tool_y1 + 124
    table_y2 = panel_y2
    draw.rectangle([tool_x1, table_y1, tool_x2, table_y2], fill="white", outline="#e0e0e0", width=1)

    # Table header
    cols = [("Time", tool_x1 + 16, 200),
            ("Level", tool_x1 + 220, 70),
            ("Module", tool_x1 + 296, 160),
            ("Message", tool_x1 + 460, tool_x2 - tool_x1 - 470)]
    draw.rectangle([tool_x1, table_y1, tool_x2, table_y1 + 32], fill="#f4f4f4")
    for label, x, _w in cols:
        draw.text((x, table_y1 + 9), label, fill="#161616", font=FONT_MD)

    # Sample rows
    rows = [
        ("12:44:58.123", "info",  "#198038", "TaskFlowEngine",  "Robot upgrade started  { robotSn: 'R-001', taskId: 'tf-42' }"),
        ("12:44:57.011", "info",  "#198038", "SshCommand",      "ssh exec  { host: '192.168.1.10', cmd: 'systemctl status mc' }"),
        ("12:44:55.882", "warn",  "#f1c21b", "SshFileTransfer", "retry attempt  { attempt: 2, max: 3 }"),
        ("12:44:54.220", "error", "#da1e28", "SshCommand",      "ssh failed  { host: '192.168.1.10', err: 'ETIMEDOUT' }"),
        ("12:44:53.001", "info",  "#198038", "App",             "HTTP  { method: 'GET', path: '/api/solutions', status: 200, durationMs: 12 }"),
        ("12:44:52.778", "debug", "#525252", "MemStore",        "cache evict  { key: 'robot:R-002', reason: 'ttl' }"),
        ("12:44:50.110", "info",  "#198038", "SseManager",      "client connected  { id: 'c-7', total: 3 }"),
        ("12:44:48.992", "error", "#da1e28", "TaskFlowEngine",  "task failed  { taskId: 'tf-41', err: 'upgrade aborted' }"),
        ("12:44:47.330", "info",  "#198038", "App",             "HTTP  { method: 'POST', path: '/api/flows', status: 201, durationMs: 87 }"),
        ("12:44:46.001", "info",  "#198038", "RobotService",    "robot list refreshed  { count: 12 }"),
    ]
    ry = table_y1 + 36
    for time, lvl, lvl_color, mod, msg in rows:
        draw.text((cols[0][1], ry), time, fill="#161616", font=FONT_SM)
        # level badge
        bw = len(lvl)*8 + 16
        draw.rounded_rectangle([cols[1][1], ry - 2, cols[1][1] + bw, ry + 16],
                               radius=8, fill=lvl_color)
        draw.text((cols[1][1] + 8, ry), lvl, fill="white", font=FONT_SM)
        draw.text((cols[2][1], ry), mod, fill="#0f62fe", font=FONT_SM)
        # truncate msg
        max_chars = (cols[3][2]) // 7
        shown = msg if len(msg) <= max_chars else msg[:max_chars-1] + "…"
        draw.text((cols[3][1], ry), shown, fill="#161616", font=FONT_SM)
        draw.line([(tool_x1, ry + 22), (tool_x2, ry + 22)], fill="#e8e8e8", width=1)
        ry += 30

    # Footer status
    footer_y = table_y2 - 26
    draw.rectangle([tool_x1, footer_y, tool_x2, table_y2], fill="#f4f4f4")
    draw.text((tool_x1 + 16, footer_y + 6),
              "Showing 10 of 487 entries  ·  Scroll down to load more  ·  0 parse errors",
              fill="#525252", font=FONT_SM)

    path = os.path.join(SYSTEM_LOGS_DIR, "01_main_view.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# System Logs: 02 — Entry Detail Drawer
# ---------------------------------------------------------------------------
def page_system_logs_entry_detail():
    W, H = 1400, 900
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_system_logs_main()
    base = Image.open(os.path.join(SYSTEM_LOGS_DIR, "01_main_view.png"))
    img.paste(base, (0, 0))

    # Drawer overlay on right side
    drawer_w = 520
    dx1 = W - drawer_w
    draw = ImageDraw.Draw(img)
    draw.rectangle([0, 0, W, H], fill="#00000040")
    draw.rectangle([dx1, 0, W, H], fill="white", outline="#c6c6c6", width=1)

    draw.text((dx1 + 24, 24), "Log Entry Detail", fill="#161616", font=FONT_LG)
    draw_button(draw, (W - 80, 20, W - 24, 52), "✕")

    # Field rows
    fields = [
        ("time",      "2026-06-07T12:44:54.220Z"),
        ("level",     "error"),
        ("module",    "SshCommand"),
        ("msg",       "ssh failed"),
        ("host",      "192.168.1.10"),
        ("port",      "22"),
        ("cmd",       "systemctl status megacosm"),
        ("err",       "ETIMEDOUT"),
        ("durationMs", "30002"),
        ("attempt",   "3"),
        ("robotSn",   "R-001"),
    ]
    fy = 80
    for k, v in fields:
        draw.text((dx1 + 24, fy), k, fill="#525252", font=FONT_SM)
        draw.text((dx1 + 180, fy), v, fill="#161616", font=FONT_MD)
        fy += 30

    # Raw JSON section
    draw.text((dx1 + 24, fy + 16), "Raw JSON", fill="#525252", font=FONT_SM)
    box_y1 = fy + 38
    box_y2 = box_y1 + 220
    draw.rectangle([dx1 + 24, box_y1, W - 24, box_y2], fill="#262626")
    raw = ('{"time":"2026-06-07T12:44:54.220Z","level":50,\n'
           ' "module":"SshCommand","msg":"ssh failed",\n'
           ' "host":"192.168.1.10","port":22,\n'
           ' "cmd":"systemctl status megacosm",\n'
           ' "err":"ETIMEDOUT","durationMs":30002,\n'
           ' "attempt":3,"robotSn":"R-001"}')
    ry = box_y1 + 10
    for line in raw.split("\n"):
        draw.text((dx1 + 36, ry), line, fill="#42be65", font=FONT_SM)
        ry += 18

    draw_button(draw, (dx1 + 24, box_y2 + 16, dx1 + 160, box_y2 + 48), "Copy JSON")

    path = os.path.join(SYSTEM_LOGS_DIR, "02_entry_detail_drawer.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# System Logs: 03 — Bundle Download Confirmation
# ---------------------------------------------------------------------------
def page_system_logs_bundle_download():
    W, H = 1400, 900
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_system_logs_main()
    base = Image.open(os.path.join(SYSTEM_LOGS_DIR, "01_main_view.png"))
    img.paste(base, (0, 0))

    draw = ImageDraw.Draw(img)
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 400, 240, 600, 420
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)

    draw.text((mx + 24, my + 20), "Download log bundle (zip)", fill="#161616", font=FONT_LG)
    draw.text((mx + 24, my + 60),
              "The selected time range will be packaged into a zip file.",
              fill="#525252", font=FONT_MD)
    draw.text((mx + 24, my + 84),
              "Matching log files are included as-is, alongside manifest.json.",
              fill="#525252", font=FONT_MD)

    draw.text((mx + 24, my + 124), "From", fill="#525252", font=FONT_SM)
    draw_input(draw, (mx + 24, my + 142, mx + mw - 24, my + 174),
               placeholder="2026-06-07 12:15:02")
    draw.text((mx + 24, my + 184), "To", fill="#525252", font=FONT_SM)
    draw_input(draw, (mx + 24, my + 202, mx + mw - 24, my + 234),
               placeholder="2026-06-07 12:45:02")

    # Preview
    draw.text((mx + 24, my + 254), "Files to be included (3)", fill="#161616", font=FONT_MD)
    preview = [
        "app.3.log     412 MB     covers 12:30:00 — 12:45:02",
        "app.2.log     500 MB     covers 10:32:11 — 12:30:00",
        "manifest.json (auto-generated)",
    ]
    py = my + 280
    for line in preview:
        draw.text((mx + 40, py), "•  " + line, fill="#525252", font=FONT_SM)
        py += 22

    draw_button(draw, (mx + mw - 220, my + mh - 60, mx + mw - 130, my + mh - 28), "Cancel")
    draw_button(draw, (mx + mw - 120, my + mh - 60, mx + mw - 24, my + mh - 28),
                "Download", bg="#0f62fe", fg="white")

    path = os.path.join(SYSTEM_LOGS_DIR, "03_bundle_download.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Solution Management: 05 — Export Progress (card-level inline loading)
# ---------------------------------------------------------------------------
def page_export_progress():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)

    draw_common_header(draw, W)
    draw_active_solution_bar(draw, W)

    draw.text((40, 120), "Solutions", fill="#161616", font=FONT_LG)
    draw_button(draw, (W-340, 120, W-180, 152), "Import solution", bg="#0f62fe", fg="white")
    draw_button(draw, (W-170, 120, W-40, 152), "Create solution", bg="#0f62fe", fg="white")
    draw_input(draw, (40, 120, 400, 152), placeholder="Search solutions...")

    # Card 1: normal
    draw_card(draw, (40, 180, W-40, 280),
              "Customer A — Site Alpha",
              "3号楼2层初次部署，共12台机器人。",
              ["customer-a", "building-3"])
    # Export button on card 1 — normal state
    draw_button(draw, (W-240, 198, W-170, 226), "Export")

    # Card 2: exporting — with spinner overlay (NOT progress bar per D11)
    cx1, cy1, cx2, cy2 = 40, 300, W-40, 400
    draw.rectangle([cx1, cy1, cx2, cy2], fill="white", outline="#e0e0e0", width=1)
    draw.text((cx1+16, cy1+12), "Customer B — Beta", fill="#161616", font=FONT_MD)
    draw.text((cx1+16, cy1+36), "Beta site deployment with 5 robots.", fill="#525252", font=FONT_SM)
    draw_button(draw, (cx2-140, cy1+14, cx2-70, cy1+42), "Open")
    # Export button replaced with spinner
    spinner_cx, spinner_cy = cx2-172, cy1+26
    draw.arc([spinner_cx-10, spinner_cy-10, spinner_cx+10, spinner_cy+10], 0, 270, fill="#0f62fe", width=2)
    draw.text((cx2-140, cy1+18), "Exporting...", fill="#0f62fe", font=FONT_SM)
    draw_button(draw, (cx2-60, cy1+14, cx2-16, cy1+42), "Cancel")

    # Card 3: success toast overlay
    toast_x, toast_y, toast_w, toast_h = W-380, 420, 340, 60
    draw.rounded_rectangle([toast_x, toast_y, toast_x+toast_w, toast_y+toast_h], radius=4, fill="#24a148")
    draw.text((toast_x+16, toast_y+10), "✓ Export complete", fill="white", font=FONT_MD)
    draw.text((toast_x+16, toast_y+32), "customer-a-site-3f2a-v1.0.3-2026-06-14T07-47-11Z.zip", fill="#c8e6c9", font=FONT_SM)

    path = os.path.join(SOL_DIR, "05_export_progress.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Solution Management: 06 — Import Modal (File Selection / Drop Zone)
# ---------------------------------------------------------------------------
def page_import_modal_select():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_solution_selector()
    draw.rectangle([0, 0, W, H], fill="#00000080")

    mx, my, mw, mh = 250, 150, 700, 500
    draw.rectangle([mx, my, mx+mw, my+mh], fill="white", outline="#c6c6c6", width=1)

    draw.text((mx+24, my+20), "Import solution", fill="#161616", font=FONT_LG)
    draw.text((mx+24, my+56), "Select a solution archive (.zip) to import.", fill="#525252", font=FONT_MD)

    # Drop zone
    dz_x1, dz_y1 = mx+24, my+100
    dz_x2, dz_y2 = mx+mw-24, my+320
    draw.rectangle([dz_x1, dz_y1, dz_x2, dz_y2], fill="#f4f4f4", outline="#8d8d8d", width=2)
    # dashed border effect
    for i in range(dz_x1+5, dz_x2-5, 15):
        draw.line([(i, dz_y1), (i+8, dz_y1)], fill="#8d8d8d", width=1)
        draw.line([(i, dz_y2), (i+8, dz_y2)], fill="#8d8d8d", width=1)
    for i in range(dz_y1+5, dz_y2-5, 15):
        draw.line([(dz_x1, i), (dz_x1, i+8)], fill="#8d8d8d", width=1)
        draw.line([(dz_x2, i), (dz_x2, i+8)], fill="#8d8d8d", width=1)

    # Upload icon (simplified)
    icon_cx = (dz_x1 + dz_x2) // 2
    icon_cy = dz_y1 + 80
    draw.ellipse([icon_cx-30, icon_cy-30, icon_cx+30, icon_cy+30], fill="white", outline="#0f62fe", width=2)
    draw.text((icon_cx-18, icon_cy-10), "⬆", fill="#0f62fe", font=ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 24) if os.path.exists("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf") else FONT)

    draw.text((icon_cx-80, icon_cy+36), "Click to browse files", fill="#0f62fe", font=FONT_MD)
    draw.text((icon_cx-80, icon_cy+56), "or drag and drop", fill="#525252", font=FONT_SM)
    draw.text((icon_cx-120, icon_cy+78), "Only .zip archives are accepted.", fill="#8d8d8d", font=FONT_SM)

    # File selected state (shown after selection)
    sel_x1, sel_y1 = mx+24, my+340
    sel_x2, sel_y2 = mx+mw-24, my+390
    draw.rectangle([sel_x1, sel_y1, sel_x2, sel_y2], fill="#f0f8ff", outline="#0f62fe", width=1)
    draw.text((sel_x1+16, sel_y1+12), "📦  customer-a-site-3f2a-v1.0.3.zip", fill="#161616", font=FONT_MD)
    draw.text((sel_x1+16, sel_y1+32), "1.2 MB · contains 23 resources · valid solution archive", fill="#24a148", font=FONT_SM)

    # Footer
    draw_button(draw, (mx+mw-220, my+mh-60, mx+mw-120, my+mh-28), "Cancel")
    draw_button(draw, (mx+mw-110, my+mh-60, mx+mw-24, my+mh-28), "Next", bg="#0f62fe", fg="white")

    path = os.path.join(SOL_DIR, "06_import_modal_select.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Solution Management: 07 — Import Conflict Resolution Modal
# ---------------------------------------------------------------------------
def page_import_conflict_modal():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_import_modal_select()
    draw.rectangle([0, 0, W, H], fill="#00000080")

    mx, my, mw, mh = 250, 170, 700, 460
    draw.rectangle([mx, my, mx+mw, my+mh], fill="white", outline="#c6c6c6", width=1)

    draw.text((mx+24, my+20), "Import solution — ID conflict", fill="#161616", font=FONT_LG)
    draw.text((mx+24, my+56), "A solution with the same ID already exists.", fill="#e0822c", font=FONT_MD)

    # Existing solution info box
    box_x1, box_y1 = mx+24, my+84
    box_x2, box_y2 = mx+mw-24, my+178
    draw.rectangle([box_x1, box_y1, box_x2, box_y2], fill="#fff8e1", outline="#f1c21b", width=1)
    draw.text((box_x1+16, box_y1+14), "⚠ Existing solution:", fill="#e0822c", font=FONT_MD)
    draw.text((box_x1+16, box_y1+38), "Name: Customer A — Site Alpha", fill="#161616", font=FONT_SM)
    draw.text((box_x1+16, box_y1+58), "ID: customer-a-site-3f2a", fill="#525252", font=FONT_SM)
    draw.text((box_x1+16, box_y1+78), "Version: 1.0.3 · Updated: 2026-06-10T08:30:00Z", fill="#8d8d8d", font=FONT_SM)

    # Resolution options
    opt_y = my + 200
    draw.text((mx+24, opt_y), "Choose how to resolve:", fill="#161616", font=FONT_MD)

    # Option 1: Rename (recommended)
    o1_y = opt_y + 30
    draw.rectangle([mx+24, o1_y, mx+mw-24, o1_y+68], fill="#f0f8ff", outline="#0f62fe", width=2)
    draw.ellipse([mx+40, o1_y+14, mx+56, o1_y+30], fill="#0f62fe")
    draw.text((mx+68, o1_y+12), "Rename imported solution (recommended)", fill="#161616", font=FONT_MD)
    draw.text((mx+68, o1_y+36), "Keep both solutions. A new unique ID will be auto-generated.", fill="#525252", font=FONT_SM)

    # Option 2: Overwrite
    o2_y = o1_y + 80
    draw.rectangle([mx+24, o2_y, mx+mw-24, o2_y+68], fill="white", outline="#c6c6c6", width=1)
    draw.ellipse([mx+40, o2_y+14, mx+56, o2_y+30], outline="#8d8d8d", width=1)
    draw.text((mx+68, o2_y+12), "Overwrite existing solution", fill="#161616", font=FONT_MD)
    draw.text((mx+68, o2_y+36), "Delete the existing solution and replace with imported data. All existing data will be lost.", fill="#da1e28", font=FONT_SM)

    # Option 3: Cancel
    o3_y = o2_y + 80
    draw.rectangle([mx+24, o3_y, mx+mw-24, o3_y+68], fill="white", outline="#c6c6c6", width=1)
    draw.ellipse([mx+40, o3_y+14, mx+56, o3_y+30], outline="#8d8d8d", width=1)
    draw.text((mx+68, o3_y+12), "Cancel import", fill="#161616", font=FONT_MD)
    draw.text((mx+68, o3_y+36), "Discard this import without making any changes.", fill="#525252", font=FONT_SM)

    draw_button(draw, (mx+mw-220, my+mh-60, mx+mw-120, my+mh-28), "Back")
    draw_button(draw, (mx+mw-110, my+mh-60, mx+mw-24, my+mh-28), "Continue", bg="#0f62fe", fg="white")

    path = os.path.join(SOL_DIR, "07_import_conflict_modal.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Solution Management: 08 — Import Progress Modal
# ---------------------------------------------------------------------------
def page_import_progress():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_solution_selector()
    draw.rectangle([0, 0, W, H], fill="#00000080")

    mx, my, mw, mh = 300, 180, 600, 440
    draw.rectangle([mx, my, mx+mw, my+mh], fill="white", outline="#c6c6c6", width=1)

    draw.text((mx+24, my+20), "Importing solution", fill="#161616", font=FONT_LG)

    # Step indicators
    steps = ["Select file", "Validation", "Import resources", "Complete"]
    step_y = my + 60
    step_start_x = mx + 24
    for i, step in enumerate(steps):
        sx = step_start_x + i * 140
        if i < 2:
            color = "#24a148"
            draw.ellipse([sx, step_y, sx+24, step_y+24], fill=color)
            draw.text((sx+7, step_y+3), "✓", fill="white", font=FONT_SM)
        elif i == 2:
            color = "#0f62fe"
            draw.ellipse([sx, step_y, sx+24, step_y+24], fill=color)
            draw.text((sx+8, step_y+3), "3", fill="white", font=FONT_SM)
        else:
            color = "#c6c6c6"
            draw.ellipse([sx, step_y, sx+24, step_y+24], outline=color, width=1)
            draw.text((sx+8, step_y+3), "4", fill="#c6c6c6", font=FONT_SM)
        draw.text((sx+30, step_y+5), step, fill=color, font=FONT_SM)
        if i < len(steps) - 1:
            line_color = "#0f62fe" if i < 2 else "#c6c6c6"
            draw.line([(sx+26, step_y+12), (sx+138, step_y+12)], fill=line_color, width=2)

    # Progress bar
    bar_y = my + 140
    bar_w = mw - 48
    draw.rectangle([mx+24, bar_y, mx+24+bar_w, bar_y+8], fill="#e0e0e0")
    draw.rectangle([mx+24, bar_y, mx+24+int(bar_w*0.45), bar_y+8], fill="#0f62fe")

    draw.text((mx+24, bar_y+24), "Importing resources... 10 of 23", fill="#161616", font=FONT_MD)
    draw.text((mx+24, bar_y+50), "Writing v1/solutions/customer-a-site-3f2a/configs/config-001.json", fill="#525252", font=FONT_SM)

    # Warnings area (if any)
    draw.text((mx+24, bar_y+80), "Warnings", fill="#161616", font=FONT_MD)
    draw.text((mx+40, bar_y+104), "• artifact-bup-002: artifact not found, reference left unresolved", fill="#e0822c", font=FONT_SM)

    # Footer
    draw_button(draw, (mx+mw-220, my+mh-60, mx+mw-120, my+mh-28), "Cancel import", bg="#fa4d56", fg="white")

    path = os.path.join(SOL_DIR, "08_import_progress.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Download Alpha2 Map: 01 — Step 1: Select Task Type
# ---------------------------------------------------------------------------
def page_download_alpha2_map_step1():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 1)

    draw.text((mx + 24, my + 110), "Step 1: Select Task Type", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 130), "The task type determines robot selection mode and parameters.", fill="#525252", font=FONT_SM)
    draw_input(draw, (mx + 24, my + 158, mx + mw - 24, my + 192), placeholder="Search task types...")

    types = [
        ("Upgrade BUP", "Upgrade the BUP firmware on selected robots.", "Multiple robots"),
        ("Upgrade Movebase", "Upgrade the Movebase software on selected robots.", "Multiple robots"),
        ("Apply Alpha2 Map", "Apply an Alpha2 format map package.", "Multiple robots"),
        ("Update IoT Gateway Config", "Update iot-gateway configuration.", "Multiple robots"),
        ("Download Alpha2 Map", "Download the Alpha2 map package from the selected robot to a local directory.", "Single robot", True),
    ]
    for i, type_info in enumerate(types):
        name, desc, mode_label = type_info[0], type_info[1], type_info[2]
        selected = len(type_info) > 3 and type_info[3]
        y = my + 208 + i * 84
        draw.rectangle([mx + 24, y, mx + mw - 24, y + 68], fill="white", outline="#0f62fe" if selected else "#c6c6c6", width=2 if selected else 1)
        if selected:
            draw.ellipse([mx + 40, y + 22, mx + 56, y + 38], fill="#0f62fe")
        else:
            draw.ellipse([mx + 40, y + 22, mx + 56, y + 38], outline="#8d8d8d", width=1)
        draw.text((mx + 70, y + 10), name, fill="#161616", font=FONT_MD)
        draw.text((mx + 70, y + 30), desc, fill="#525252", font=FONT_SM)
        draw.text((mx + 70, y + 48), f"Robot selection: {mode_label}", fill="#8d8d8d", font=FONT_SM)

    draw_button(draw, (mx + mw - 220, my + mh - 60, mx + mw - 120, my + mh - 28), "Cancel")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")

    path = os.path.join(DOWNLOAD_ALPHA2_DIR, "01_create_task_step1_type.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Download Alpha2 Map: 02 — Step 2: Select Robot (Single, radio buttons)
# ---------------------------------------------------------------------------
def page_download_alpha2_map_step2():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 2)

    draw.text((mx + 24, my + 110), "Step 2: Select Robots", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 130), "Task type: Download Alpha2 Map (Single robot)", fill="#525252", font=FONT_SM)
    draw.text((mx + 24, my + 148), "Select exactly one target robot to download the map package from.", fill="#525252", font=FONT_SM)
    draw_input(draw, (mx + 24, my + 174, mx + mw - 140, my + 208), placeholder="Search robots...")
    draw_button(draw, (mx + mw - 130, my + 174, mx + mw - 24, my + 208), "Sort")

    y = my + 228
    draw.rectangle([mx + 24, y, mx + mw - 24, y + 36], fill="#e0e0e0")
    draw.text((mx + 60, y + 9), "Alias", fill="#161616", font=FONT_MD)
    draw.text((mx + 220, y + 9), "Address", fill="#161616", font=FONT_MD)
    draw.text((mx + 380, y + 9), "Model", fill="#161616", font=FONT_MD)

    robots = [
        (True, "AGV-01", "192.168.1.101:22", "X100"),
        (False, "AGV-02", "192.168.1.102:22", "X100"),
        (False, "AGV-03", "robot-03.local:22", "X200"),
    ]
    for i, (checked, alias, address, model) in enumerate(robots):
        y = my + 268 + i * 44
        fill = "white" if i % 2 == 0 else "#fafafa"
        draw.rectangle([mx + 24, y, mx + mw - 24, y + 40], fill=fill, outline="#e0e0e0", width=1)
        rb_x, rb_y = mx + 44, y + 10
        draw.ellipse([rb_x, rb_y, rb_x + 16, rb_y + 16], outline="#555", width=1)
        if checked:
            draw.ellipse([rb_x + 4, rb_y + 4, rb_x + 12, rb_y + 12], fill="#0f62fe")
        draw.text((mx + 100, y + 10), alias, fill="#161616", font=FONT_SM)
        draw.text((mx + 220, y + 10), address, fill="#525252", font=FONT_SM)
        draw.text((mx + 380, y + 10), model, fill="#525252", font=FONT_SM)

    draw.text((mx + 24, my + mh - 80), "1 robot selected", fill="#525252", font=FONT_SM)
    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")

    path = os.path.join(DOWNLOAD_ALPHA2_DIR, "02_create_task_step2_robots.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Download Alpha2 Map: 03 — Step 3: Configure Parameter (localTargetDir)
# ---------------------------------------------------------------------------
def page_download_alpha2_map_step3():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 3)

    draw.text((mx + 24, my + 110), "Step 3: Configure Parameters", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 132), "Task: Download Alpha2 Map", fill="#525252", font=FONT_SM)
    draw.text((mx + 24, my + 148), "Parameters are rendered dynamically based on task type.", fill="#8d8d8d", font=FONT_SM)

    y = my + 190
    draw.text((mx + 44, y), "Local target directory *", fill="#161616", font=FONT_MD)
    draw.text((mx + 44, y + 22), "Directory on this machine where map.zip will be saved.", fill="#525252", font=FONT_SM)
    draw_input(draw, (mx + 44, y + 46, mx + mw - 44, y + 78), placeholder="/tmp")
    draw.text((mx + 44, y + 90), "The file map.zip from /opt/cosmos/map/preview/sketch.zip will be saved to:", fill="#a8a8a8", font=FONT_SM)
    draw.text((mx + 44, y + 108), "/tmp/map.zip", fill="#0f62fe", font=FONT_SM)

    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")

    path = os.path.join(DOWNLOAD_ALPHA2_DIR, "03_create_task_step3_params.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Download Alpha2 Map: 04 — Step 4: Confirm and Create
# ---------------------------------------------------------------------------
def page_download_alpha2_map_step4():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 4)

    draw.text((mx + 24, my + 110), "Step 4: Confirm", fill="#161616", font=FONT_MD)

    fields = [
        ("Task Type", "Download Alpha2 Map"),
        ("Target Robots", "AGV-01 (192.168.1.101:22)"),
        ("Local target directory", "/tmp"),
    ]
    fy = my + 160
    for label, value in fields:
        draw.text((mx + 24, fy), label + ":", fill="#525252", font=FONT_MD)
        draw.text((mx + 220, fy), value, fill="#161616", font=FONT_MD)
        fy += 40

    draw.text((mx + 24, fy + 10), "Are you sure you want to create this task?", fill="#161616", font=FONT_MD)

    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Create", bg="#0f62fe", fg="white")

    path = os.path.join(DOWNLOAD_ALPHA2_DIR, "04_create_task_step4_confirm.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# App Installation: 01 --- Step 1: Select Task Type (Multi-robot)
# ---------------------------------------------------------------------------
def page_app_install_step1():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 1)
    draw.text((mx + 24, my + 110), "Step 1: Select Task Type", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 130), "The task type determines robot selection mode and parameters.", fill="#525252", font=FONT_SM)
    draw_input(draw, (mx + 24, my + 158, mx + mw - 24, my + 192), placeholder="Search task types...")
    types = [
        ("Upgrade BUP", "Upgrade the BUP firmware on selected robots.", "Multiple robots"),
        ("Install App", "Install or upgrade an app on selected robots.", "Multiple robots", True),
        ("Upgrade Movebase", "Upgrade the Movebase software on selected robots.", "Multiple robots"),
        ("Apply Alpha2 Map", "Apply an Alpha2 format map package.", "Multiple robots"),
        ("Update IoT Gateway Config", "Update iot-gateway configuration.", "Multiple robots"),
        ("Download Alpha2 Map", "Download the Alpha2 map package from the selected robot to a local directory.", "Single robot"),
    ]
    for i, type_info in enumerate(types):
        name, desc, mode_label = type_info[0], type_info[1], type_info[2]
        selected = len(type_info) > 3 and type_info[3]
        y = my + 208 + i * 68
        draw.rectangle([mx + 24, y, mx + mw - 24, y + 56], fill="white", outline="#0f62fe" if selected else "#c6c6c6", width=2 if selected else 1)
        if selected:
            draw.ellipse([mx + 40, y + 16, mx + 56, y + 32], fill="#0f62fe")
        else:
            draw.ellipse([mx + 40, y + 16, mx + 56, y + 32], outline="#8d8d8d", width=1)
        draw.text((mx + 70, y + 8), name, fill="#161616", font=FONT_MD)
        draw.text((mx + 70, y + 26), desc, fill="#525252", font=FONT_SM)
        draw.text((mx + 70, y + 40), f"Robot selection: {mode_label}", fill="#8d8d8d", font=FONT_SM)
    draw_button(draw, (mx + mw - 220, my + mh - 60, mx + mw - 120, my + mh - 28), "Cancel")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")
    path = os.path.join(APP_INSTALL_DIR, "01_create_task_step1_type.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# App Installation: 02 --- Step 2: Select Robots (Multi, checkboxes)
# ---------------------------------------------------------------------------
def page_app_install_step2():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 2)
    draw.text((mx + 24, my + 110), "Step 2: Select Robots", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 130), "Task type: Install App (Multiple robots)", fill="#525252", font=FONT_SM)
    draw_input(draw, (mx + 24, my + 158, mx + mw - 140, my + 192), placeholder="Search robots...")
    draw_button(draw, (mx + mw - 130, my + 158, mx + mw - 24, my + 192), "Sort")
    robots = [(True, "AGV-01", "192.168.1.101:22", "X100"), (False, "AGV-02", "192.168.1.102:22", "X100"), (False, "AGV-03", "robot-03.local:22", "X200")]
    draw.rectangle([mx + 24, my + 208, mx + mw - 24, my + 240], fill="#f4f4f4", outline="#e0e0e0", width=1)
    draw.rectangle([mx + 40, my + 216, mx + 52, my + 228], fill="#0f62fe")
    draw.text((mx + 62, my + 214), "Select all robots", fill="#161616", font=FONT_SM)
    for i, (checked, alias, address, model) in enumerate(robots):
        y = my + 248 + i * 44
        fill = "white" if i % 2 == 0 else "#fafafa"
        draw.rectangle([mx + 24, y, mx + mw - 24, y + 40], fill=fill, outline="#e0e0e0", width=1)
        cb_x, cb_y = mx + 44, y + 10
        if checked and i == 0:
            draw.rectangle([cb_x, cb_y, cb_x + 16, cb_y + 16], fill="#0f62fe")
            draw.line([cb_x + 4, cb_y + 8, cb_x + 7, cb_y + 12, cb_x + 12, cb_y + 4], fill="white", width=2)
        else:
            draw.rectangle([cb_x, cb_y, cb_x + 16, cb_y + 16], outline="#8d8d8d", width=1)
        draw.text((mx + 100, y + 10), alias, fill="#161616", font=FONT_SM)
        draw.text((mx + 220, y + 10), address, fill="#525252", font=FONT_SM)
        draw.text((mx + 380, y + 10), model, fill="#525252", font=FONT_SM)
    draw.text((mx + 24, my + mh - 80), "1 robot selected", fill="#525252", font=FONT_SM)
    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")
    path = os.path.join(APP_INSTALL_DIR, "02_create_task_step2_robots.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# App Installation: 03 --- Step 3: Configure Parameter (artifactId via selector)
# ---------------------------------------------------------------------------
def page_app_install_step3():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 3)
    draw.text((mx + 24, my + 110), "Step 3: Configure Parameters", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 132), "Task: Install App", fill="#525252", font=FONT_SM)
    y = my + 180
    draw.text((mx + 44, y), "Artifact file *", fill="#161616", font=FONT_MD)
    draw.text((mx + 44, y + 22), "Select the APK artifact to install on the target robots.", fill="#525252", font=FONT_SM)
    draw_button(draw, (mx + 44, y + 46, mx + 260, y + 78), "Select artifact", bg="#e0e0e0", fg="#161616")
    draw.text((mx + 280, y + 54), "GGR-2.4.9661-release.apk", fill="#0f62fe", font=FONT_MD)
    draw.text((mx + 44, y + 90), "The selected APK will be uploaded to each robot and installed.", fill="#a8a8a8", font=FONT_SM)
    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")
    path = os.path.join(APP_INSTALL_DIR, "03_create_task_step3_params.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# App Installation: 04 --- Step 4: Confirm and Create
# ---------------------------------------------------------------------------
def page_app_install_step4():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 4)
    draw.text((mx + 24, my + 110), "Step 4: Confirm", fill="#161616", font=FONT_MD)
    fields = [("Task Type", "Install App"), ("Target Robots", "AGV-01 (192.168.1.101:22)"), ("Artifact", "GGR-2.4.9661-release.apk")]
    fy = my + 160
    for label, value in fields:
        draw.text((mx + 24, fy), label + ":", fill="#525252", font=FONT_MD)
        draw.text((mx + 220, fy), value, fill="#161616", font=FONT_MD)
        fy += 40
    draw.text((mx + 24, fy + 10), "Are you sure you want to create this task?", fill="#161616", font=FONT_MD)
    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Create", bg="#0f62fe", fg="white")
    path = os.path.join(APP_INSTALL_DIR, "04_create_task_step4_confirm.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Install Deb Package: 01 --- Step 1: Select Task Type (Multi-robot)
# ---------------------------------------------------------------------------
def page_install_deb_step1():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 1)
    draw.text((mx + 24, my + 110), "Step 1: Select Task Type", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 130), "The task type determines robot selection mode and parameters.", fill="#525252", font=FONT_SM)
    draw_input(draw, (mx + 24, my + 158, mx + mw - 24, my + 192), placeholder="Search task types...")
    types = [
        ("Install Deb Package", "Install or upgrade a local .deb package on selected robots.", "Multiple robots", True),
        ("Upgrade BUP", "Upgrade the BUP firmware on selected robots.", "Multiple robots"),
        ("Install App", "Install or upgrade an app on selected robots.", "Multiple robots"),
        ("Upgrade Movebase", "Upgrade the Movebase software on selected robots.", "Multiple robots"),
        ("Apply Alpha2 Map", "Apply an Alpha2 format map package.", "Multiple robots"),
    ]
    for i, type_info in enumerate(types):
        name, desc, mode_label = type_info[0], type_info[1], type_info[2]
        selected = len(type_info) > 3 and type_info[3]
        y = my + 208 + i * 58
        draw.rectangle([mx + 24, y, mx + mw - 24, y + 54], fill="white", outline="#0f62fe" if selected else "#c6c6c6", width=2 if selected else 1)
        if selected:
            draw.ellipse([mx + 40, y + 16, mx + 56, y + 32], fill="#0f62fe")
        else:
            draw.ellipse([mx + 40, y + 16, mx + 56, y + 32], outline="#8d8d8d", width=1)
        draw.text((mx + 70, y + 4), name, fill="#161616", font=FONT_MD)
        draw.text((mx + 70, y + 23), desc, fill="#525252", font=FONT_SM)
        draw.text((mx + 70, y + 38), f"Robot selection: {mode_label}", fill="#8d8d8d", font=FONT_SM)
    draw_button(draw, (mx + mw - 220, my + mh - 60, mx + mw - 120, my + mh - 28), "Cancel")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")
    path = os.path.join(INSTALL_DEB_DIR, "01_create_task_step1_type.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Install Deb Package: 02 --- Step 2: Select Robots (Multi, checkboxes)
# ---------------------------------------------------------------------------
def page_install_deb_step2():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 2)
    draw.text((mx + 24, my + 110), "Step 2: Select Robots", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 130), "Task type: Install Deb Package (Multiple robots)", fill="#525252", font=FONT_SM)
    draw_input(draw, (mx + 24, my + 158, mx + mw - 140, my + 192), placeholder="Search robots...")
    draw_button(draw, (mx + mw - 130, my + 158, mx + mw - 24, my + 192), "Sort")
    robots = [(True, "AGV-01", "192.168.1.101:22", "X100"), (False, "AGV-02", "192.168.1.102:22", "X100"), (False, "AGV-03", "robot-03.local:22", "X200")]
    draw.rectangle([mx + 24, my + 208, mx + mw - 24, my + 240], fill="#f4f4f4", outline="#e0e0e0", width=1)
    draw.rectangle([mx + 40, my + 216, mx + 52, my + 228], fill="#0f62fe")
    draw.text((mx + 62, my + 214), "Select all robots", fill="#161616", font=FONT_SM)
    for i, (checked, alias, address, model) in enumerate(robots):
        y = my + 248 + i * 44
        fill = "white" if i % 2 == 0 else "#fafafa"
        draw.rectangle([mx + 24, y, mx + mw - 24, y + 40], fill=fill, outline="#e0e0e0", width=1)
        cb_x, cb_y = mx + 44, y + 10
        if checked and i == 0:
            draw.rectangle([cb_x, cb_y, cb_x + 16, cb_y + 16], fill="#0f62fe")
            draw.line([cb_x + 4, cb_y + 8, cb_x + 7, cb_y + 12, cb_x + 12, cb_y + 4], fill="white", width=2)
        else:
            draw.rectangle([cb_x, cb_y, cb_x + 16, cb_y + 16], outline="#8d8d8d", width=1)
        draw.text((mx + 100, y + 10), alias, fill="#161616", font=FONT_SM)
        draw.text((mx + 220, y + 10), address, fill="#525252", font=FONT_SM)
        draw.text((mx + 380, y + 10), model, fill="#525252", font=FONT_SM)
    draw.text((mx + 24, my + mh - 80), "1 robot selected", fill="#525252", font=FONT_SM)
    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")
    path = os.path.join(INSTALL_DEB_DIR, "02_create_task_step2_robots.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Install Deb Package: 03 --- Step 3: Configure Parameter (artifact selector)
# ---------------------------------------------------------------------------
def page_install_deb_step3():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 3)
    draw.text((mx + 24, my + 110), "Step 3: Configure Parameters", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 132), "Task: Install Deb Package", fill="#525252", font=FONT_SM)
    y = my + 180
    draw.text((mx + 44, y), "Deb package (.deb) *", fill="#161616", font=FONT_MD)
    draw.text((mx + 44, y + 22), "Select the .deb package to install.", fill="#525252", font=FONT_SM)
    draw.text((mx + 44, y + 38), "Existing configuration files are preserved on conffile conflicts.", fill="#525252", font=FONT_SM)
    draw_button(draw, (mx + 44, y + 58, mx + 260, y + 90), "Select artifact", bg="#e0e0e0", fg="#161616")
    draw.text((mx + 280, y + 66), "cosmos-manifests_5.3.2148_arm64.deb", fill="#0f62fe", font=FONT_MD)
    draw.text((mx + 44, y + 104), "The selected .deb will be uploaded to each robot and installed with dpkg.", fill="#a8a8a8", font=FONT_SM)
    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")
    path = os.path.join(INSTALL_DEB_DIR, "03_create_task_step3_params.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Install Deb Package: 04 --- Step 4: Confirm and Create
# ---------------------------------------------------------------------------
def page_install_deb_step4():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 4)
    draw.text((mx + 24, my + 110), "Step 4: Confirm", fill="#161616", font=FONT_MD)
    fields = [("Task Type", "Install Deb Package"), ("Target Robots", "AGV-01 (192.168.1.101:22)"), ("Artifact", "cosmos-manifests_5.3.2148_arm64.deb")]
    fy = my + 160
    for label, value in fields:
        draw.text((mx + 24, fy), label + ":", fill="#525252", font=FONT_MD)
        draw.text((mx + 220, fy), value, fill="#161616", font=FONT_MD)
        fy += 40
    draw.text((mx + 24, fy + 10), "Are you sure you want to create this task?", fill="#161616", font=FONT_MD)
    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Create", bg="#0f62fe", fg="white")
    path = os.path.join(INSTALL_DEB_DIR, "04_create_task_step4_confirm.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Update Algorithm Config: 01 --- Step 1: Select Task Type (Multi-robot)
# ---------------------------------------------------------------------------
def page_update_algorithm_config_step1():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 1)
    draw.text((mx + 24, my + 110), "Step 1: Select Task Type", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 130), "The task type determines robot selection mode and parameters.", fill="#525252", font=FONT_SM)
    draw_input(draw, (mx + 24, my + 158, mx + mw - 24, my + 192), placeholder="Search task types...")
    types = [
        ("Upgrade BUP", "Upgrade the BUP firmware on selected robots.", "Multiple robots"),
        ("Apply Alpha2 Map", "Apply an Alpha2 format map package to selected robots.", "Multiple robots"),
        ("Update IoT Gateway Config", "Update iot-gateway configuration and restart related services on selected robots.", "Multiple robots"),
        ("Update Algorithm Config", "Update the algorithm config package on selected robots and deploy it to /opt/cosmos/etc/rdconf/config_tree.", "Multiple robots", True),
        ("Download Alpha2 Map", "Download the Alpha2 map package from the selected robot to a local directory.", "Single robot"),
    ]
    for i, type_info in enumerate(types):
        name, desc, mode_label = type_info[0], type_info[1], type_info[2]
        selected = len(type_info) > 3 and type_info[3]
        y = my + 208 + i * 68
        draw.rectangle([mx + 24, y, mx + mw - 24, y + 56], fill="white", outline="#0f62fe" if selected else "#c6c6c6", width=2 if selected else 1)
        if selected:
            draw.ellipse([mx + 40, y + 16, mx + 56, y + 32], fill="#0f62fe")
        else:
            draw.ellipse([mx + 40, y + 16, mx + 56, y + 32], outline="#8d8d8d", width=1)
        draw.text((mx + 70, y + 8), name, fill="#161616", font=FONT_MD)
        draw.text((mx + 70, y + 26), desc[:72], fill="#525252", font=FONT_SM)
        draw.text((mx + 70, y + 40), f"Robot selection: {mode_label}", fill="#8d8d8d", font=FONT_SM)
    draw_button(draw, (mx + mw - 220, my + mh - 60, mx + mw - 120, my + mh - 28), "Cancel")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")
    path = os.path.join(UPDATE_ALGORITHM_CONFIG_DIR, "01_create_task_step1_type.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Update Algorithm Config: 02 --- Step 2: Select Robots (Multi, checkboxes)
# ---------------------------------------------------------------------------
def page_update_algorithm_config_step2():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 2)
    draw.text((mx + 24, my + 110), "Step 2: Select Robots", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 130), "Task type: Update Algorithm Config (Multiple robots)", fill="#525252", font=FONT_SM)
    draw.text((mx + 24, my + 148), "Select one or more target robots to update the algorithm config.", fill="#525252", font=FONT_SM)
    draw_input(draw, (mx + 24, my + 174, mx + mw - 140, my + 208), placeholder="Search robots...")
    draw_button(draw, (mx + mw - 130, my + 174, mx + mw - 24, my + 208), "Sort")
    draw.rectangle([mx + 24, my + 228, mx + mw - 24, my + 260], fill="#f4f4f4", outline="#e0e0e0", width=1)
    draw.rectangle([mx + 40, my + 236, mx + 52, my + 248], fill="#0f62fe")
    draw.text((mx + 62, my + 234), "Select all robots", fill="#161616", font=FONT_SM)
    robots = [(True, "AGV-01", "192.168.1.101:22", "X100"), (True, "AGV-02", "192.168.1.102:22", "X100"), (False, "AGV-03", "robot-03.local:22", "X200")]
    for i, (checked, alias, address, model) in enumerate(robots):
        y = my + 268 + i * 44
        fill = "white" if i % 2 == 0 else "#fafafa"
        draw.rectangle([mx + 24, y, mx + mw - 24, y + 40], fill=fill, outline="#e0e0e0", width=1)
        cb_x, cb_y = mx + 44, y + 10
        draw.rectangle([cb_x, cb_y, cb_x + 16, cb_y + 16], outline="#555", width=1)
        if checked:
            draw.line([cb_x + 3, cb_y + 8, cb_x + 7, cb_y + 12, cb_x + 13, cb_y + 4], fill="#0f62fe", width=2)
        draw.text((mx + 100, y + 10), alias, fill="#161616", font=FONT_SM)
        draw.text((mx + 220, y + 10), address, fill="#525252", font=FONT_SM)
        draw.text((mx + 380, y + 10), model, fill="#525252", font=FONT_SM)
    draw.text((mx + 24, my + mh - 80), "2 robots selected", fill="#525252", font=FONT_SM)
    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")
    path = os.path.join(UPDATE_ALGORITHM_CONFIG_DIR, "02_create_task_step2_robots.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Update Algorithm Config: 03 --- Step 3: Configure Parameter (artifactId)
# ---------------------------------------------------------------------------
def page_update_algorithm_config_step3():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 3)
    draw.text((mx + 24, my + 110), "Step 3: Configure Parameters", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 132), "Task: Update Algorithm Config", fill="#525252", font=FONT_SM)
    draw.text((mx + 24, my + 148), "Parameters are rendered dynamically based on task type.", fill="#8d8d8d", font=FONT_SM)
    y = my + 180
    draw.text((mx + 44, y), "Algorithm config package *", fill="#161616", font=FONT_MD)
    draw.text((mx + 44, y + 22), "Select the algorithm config zip artifact to deploy.", fill="#525252", font=FONT_SM)
    draw_input(draw, (mx + 44, y + 46, mx + mw - 44, y + 74), placeholder="Search artifacts...")
    list_y = y + 88
    rows = [
        ("algorithm_config_v1.2.zip", "8.6 MB", True),
        ("algorithm_config_v1.1.zip", "8.2 MB", False),
        ("rdconf_test.zip", "7.9 MB", False),
    ]
    for name, size, selected in rows:
        bg = "#e5f0ff" if selected else "white"
        draw.rectangle([mx + 44, list_y, mx + mw - 44, list_y + 28], fill=bg, outline="#e0e0e0", width=1)
        draw.text((mx + 56, list_y + 6), name, fill="#161616", font=FONT_SM)
        draw.text((mx + mw - 110, list_y + 6), size, fill="#525252", font=FONT_SM)
        list_y += 30
    draw.text((mx + 44, list_y + 6), "Deploy target: /opt/cosmos/etc/rdconf/config_tree", fill="#0f62fe", font=FONT_SM)
    draw.text((mx + 44, list_y + 24), "The package overwrites same-named files; no service restart is performed.", fill="#a8a8a8", font=FONT_SM)
    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")
    path = os.path.join(UPDATE_ALGORITHM_CONFIG_DIR, "03_create_task_step3_params.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Update Algorithm Config: 04 --- Step 4: Confirm and Create
# ---------------------------------------------------------------------------
def page_update_algorithm_config_step4():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 4)
    draw.text((mx + 24, my + 110), "Step 4: Confirm", fill="#161616", font=FONT_MD)
    fields = [
        ("Task Type", "Update Algorithm Config"),
        ("Target Robots", "AGV-01, AGV-02"),
        ("Algorithm config package", "algorithm_config_v1.2.zip (8.6 MB)"),
    ]
    fy = my + 160
    for label, value in fields:
        draw.text((mx + 24, fy), label + ":", fill="#525252", font=FONT_MD)
        draw.text((mx + 250, fy), value, fill="#161616", font=FONT_MD)
        fy += 40
    draw.text((mx + 24, fy + 10), "Are you sure you want to create this task?", fill="#161616", font=FONT_MD)
    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Create", bg="#0f62fe", fg="white")
    path = os.path.join(UPDATE_ALGORITHM_CONFIG_DIR, "04_create_task_step4_confirm.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Update VRS Config: 01 --- Step 1: Select Task Type (Multi-robot)
# ---------------------------------------------------------------------------
def page_update_vrs_config_step1():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 1)
    draw.text((mx + 24, my + 110), "Step 1: Select Task Type", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 130), "The task type determines robot selection mode and parameters.", fill="#525252", font=FONT_SM)
    draw_input(draw, (mx + 24, my + 158, mx + mw - 24, my + 192), placeholder="Search task types...")
    types = [
        ("Upgrade BUP", "Upgrade the BUP firmware on selected robots.", "Multiple robots"),
        ("Apply Alpha2 Map", "Apply an Alpha2 format map package to selected robots.", "Multiple robots"),
        ("Update IoT Gateway Config", "Update iot-gateway configuration and restart related services on selected robots.", "Multiple robots"),
        ("Update VRS Config", "Update the VRS config package on selected robots, deploy it to /opt/cosmos/usr/vrs, and restart cosmos-vrs.service.", "Multiple robots", True),
        ("Download Alpha2 Map", "Download the Alpha2 map package from the selected robot to a local directory.", "Single robot"),
    ]
    for i, type_info in enumerate(types):
        name, desc, mode_label = type_info[0], type_info[1], type_info[2]
        selected = len(type_info) > 3 and type_info[3]
        y = my + 208 + i * 68
        draw.rectangle([mx + 24, y, mx + mw - 24, y + 56], fill="white", outline="#0f62fe" if selected else "#c6c6c6", width=2 if selected else 1)
        if selected:
            draw.ellipse([mx + 40, y + 16, mx + 56, y + 32], fill="#0f62fe")
        else:
            draw.ellipse([mx + 40, y + 16, mx + 56, y + 32], outline="#8d8d8d", width=1)
        draw.text((mx + 70, y + 8), name, fill="#161616", font=FONT_MD)
        draw.text((mx + 70, y + 26), desc[:78], fill="#525252", font=FONT_SM)
        draw.text((mx + 70, y + 40), f"Robot selection: {mode_label}", fill="#8d8d8d", font=FONT_SM)
    draw_button(draw, (mx + mw - 220, my + mh - 60, mx + mw - 120, my + mh - 28), "Cancel")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")
    path = os.path.join(UPDATE_VRS_CONFIG_DIR, "01_create_task_step1_type.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Update VRS Config: 02 --- Step 2: Select Robots (Multi, checkboxes)
# ---------------------------------------------------------------------------
def page_update_vrs_config_step2():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 2)
    draw.text((mx + 24, my + 110), "Step 2: Select Robots", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 130), "Task type: Update VRS Config (Multiple robots)", fill="#525252", font=FONT_SM)
    draw.text((mx + 24, my + 148), "Select one or more target robots to update the VRS config.", fill="#525252", font=FONT_SM)
    draw_input(draw, (mx + 24, my + 174, mx + mw - 140, my + 208), placeholder="Search robots...")
    draw_button(draw, (mx + mw - 130, my + 174, mx + mw - 24, my + 208), "Sort")
    draw.rectangle([mx + 24, my + 228, mx + mw - 24, my + 260], fill="#f4f4f4", outline="#e0e0e0", width=1)
    draw.rectangle([mx + 40, my + 236, mx + 52, my + 248], fill="#0f62fe")
    draw.text((mx + 62, my + 234), "Select all robots", fill="#161616", font=FONT_SM)
    robots = [(True, "AGV-01", "192.168.1.101:22", "X100"), (True, "AGV-02", "192.168.1.102:22", "X100"), (False, "AGV-03", "robot-03.local:22", "X200")]
    for i, (checked, alias, address, model) in enumerate(robots):
        y = my + 268 + i * 44
        fill = "white" if i % 2 == 0 else "#fafafa"
        draw.rectangle([mx + 24, y, mx + mw - 24, y + 40], fill=fill, outline="#e0e0e0", width=1)
        cb_x, cb_y = mx + 44, y + 10
        draw.rectangle([cb_x, cb_y, cb_x + 16, cb_y + 16], outline="#555", width=1)
        if checked:
            draw.line([cb_x + 3, cb_y + 8, cb_x + 7, cb_y + 12, cb_x + 13, cb_y + 4], fill="#0f62fe", width=2)
        draw.text((mx + 100, y + 10), alias, fill="#161616", font=FONT_SM)
        draw.text((mx + 220, y + 10), address, fill="#525252", font=FONT_SM)
        draw.text((mx + 380, y + 10), model, fill="#525252", font=FONT_SM)
    draw.text((mx + 24, my + mh - 80), "2 robots selected", fill="#525252", font=FONT_SM)
    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")
    path = os.path.join(UPDATE_VRS_CONFIG_DIR, "02_create_task_step2_robots.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Update VRS Config: 03 --- Step 3: Configure Parameter (artifactId)
# ---------------------------------------------------------------------------
def page_update_vrs_config_step3():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 3)
    draw.text((mx + 24, my + 110), "Step 3: Configure Parameters", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 132), "Task: Update VRS Config", fill="#525252", font=FONT_SM)
    draw.text((mx + 24, my + 148), "Parameters are rendered dynamically based on task type.", fill="#8d8d8d", font=FONT_SM)
    y = my + 180
    draw.text((mx + 44, y), "VRS config package *", fill="#161616", font=FONT_MD)
    draw.text((mx + 44, y + 22), "Select the VRS config zip artifact to deploy.", fill="#525252", font=FONT_SM)
    draw_input(draw, (mx + 44, y + 46, mx + mw - 44, y + 74), placeholder="Search artifacts...")
    list_y = y + 88
    rows = [
        ("vrs_config_v1.2.zip", "4.8 MB", True),
        ("vrs_config_v1.1.zip", "4.6 MB", False),
        ("vrs_config_test.zip", "4.5 MB", False),
    ]
    for name, size, selected in rows:
        bg = "#e5f0ff" if selected else "white"
        draw.rectangle([mx + 44, list_y, mx + mw - 44, list_y + 28], fill=bg, outline="#e0e0e0", width=1)
        draw.text((mx + 56, list_y + 6), name, fill="#161616", font=FONT_SM)
        draw.text((mx + mw - 110, list_y + 6), size, fill="#525252", font=FONT_SM)
        list_y += 30
    draw.text((mx + 44, list_y + 6), "Ownership: vrs=root, behavior=cosmos, device=root", fill="#0f62fe", font=FONT_SM)
    draw.text((mx + 44, list_y + 24), "Overwrites same-named files, fixes ownership, then restarts VRS.", fill="#a8a8a8", font=FONT_SM)
    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")
    path = os.path.join(UPDATE_VRS_CONFIG_DIR, "03_create_task_step3_params.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Update VRS Config: 04 --- Step 4: Confirm and Create
# ---------------------------------------------------------------------------
def page_update_vrs_config_step4():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 4)
    draw.text((mx + 24, my + 110), "Step 4: Confirm", fill="#161616", font=FONT_MD)
    fields = [
        ("Task Type", "Update VRS Config"),
        ("Target Robots", "AGV-01, AGV-02"),
        ("VRS config package", "vrs_config_v1.2.zip (4.8 MB)"),
    ]
    fy = my + 160
    for label, value in fields:
        draw.text((mx + 24, fy), label + ":", fill="#525252", font=FONT_MD)
        draw.text((mx + 250, fy), value, fill="#161616", font=FONT_MD)
        fy += 40
    draw.text((mx + 24, fy + 10), "Are you sure you want to create this task?", fill="#161616", font=FONT_MD)
    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Create", bg="#0f62fe", fg="white")
    path = os.path.join(UPDATE_VRS_CONFIG_DIR, "04_create_task_step4_confirm.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Update Flagfile Config: 01 --- Step 1: Select Task Type (Multi-robot)
# ---------------------------------------------------------------------------
def page_update_flagfile_config_step1():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 1)
    draw.text((mx + 24, my + 110), "Step 1: Select Task Type", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 130), "The task type determines robot selection mode and parameters.", fill="#525252", font=FONT_SM)
    draw_input(draw, (mx + 24, my + 158, mx + mw - 24, my + 192), placeholder="Search task types...")
    types = [
        ("Upgrade BUP", "Upgrade the BUP firmware on selected robots.", "Multiple robots"),
        ("Apply Alpha2 Map", "Apply an Alpha2 format map package to selected robots.", "Multiple robots"),
        ("Update IoT Gateway Config", "Update iot-gateway configuration and restart related services on selected robots.", "Multiple robots"),
        ("Update Flagfile Config", "Update the flagfile config package on selected robots and deploy it to /opt/cosmos/etc/rdconf/destiny_box.", "Multiple robots", True),
        ("Download Alpha2 Map", "Download the Alpha2 map package from the selected robot to a local directory.", "Single robot"),
    ]
    for i, type_info in enumerate(types):
        name, desc, mode_label = type_info[0], type_info[1], type_info[2]
        selected = len(type_info) > 3 and type_info[3]
        y = my + 208 + i * 68
        draw.rectangle([mx + 24, y, mx + mw - 24, y + 56], fill="white", outline="#0f62fe" if selected else "#c6c6c6", width=2 if selected else 1)
        if selected:
            draw.ellipse([mx + 40, y + 16, mx + 56, y + 32], fill="#0f62fe")
        else:
            draw.ellipse([mx + 40, y + 16, mx + 56, y + 32], outline="#8d8d8d", width=1)
        draw.text((mx + 70, y + 8), name, fill="#161616", font=FONT_MD)
        draw.text((mx + 70, y + 26), desc[:78], fill="#525252", font=FONT_SM)
        draw.text((mx + 70, y + 40), f"Robot selection: {mode_label}", fill="#8d8d8d", font=FONT_SM)
    draw_button(draw, (mx + mw - 220, my + mh - 60, mx + mw - 120, my + mh - 28), "Cancel")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")
    path = os.path.join(UPDATE_FLAGFILE_CONFIG_DIR, "01_create_task_step1_type.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Update Flagfile Config: 02 --- Step 2: Select Robots (Multi, checkboxes)
# ---------------------------------------------------------------------------
def page_update_flagfile_config_step2():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 2)
    draw.text((mx + 24, my + 110), "Step 2: Select Robots", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 130), "Task type: Update Flagfile Config (Multiple robots)", fill="#525252", font=FONT_SM)
    draw.text((mx + 24, my + 148), "Select one or more target robots to update the flagfile config.", fill="#525252", font=FONT_SM)
    draw_input(draw, (mx + 24, my + 174, mx + mw - 140, my + 208), placeholder="Search robots...")
    draw_button(draw, (mx + mw - 130, my + 174, mx + mw - 24, my + 208), "Sort")
    draw.rectangle([mx + 24, my + 228, mx + mw - 24, my + 260], fill="#f4f4f4", outline="#e0e0e0", width=1)
    draw.rectangle([mx + 40, my + 236, mx + 52, my + 248], fill="#0f62fe")
    draw.text((mx + 62, my + 234), "Select all robots", fill="#161616", font=FONT_SM)
    robots = [(True, "AGV-01", "192.168.1.101:22", "X100"), (True, "AGV-02", "192.168.1.102:22", "X100"), (False, "AGV-03", "robot-03.local:22", "X200")]
    for i, (checked, alias, address, model) in enumerate(robots):
        y = my + 268 + i * 44
        fill = "white" if i % 2 == 0 else "#fafafa"
        draw.rectangle([mx + 24, y, mx + mw - 24, y + 40], fill=fill, outline="#e0e0e0", width=1)
        cb_x, cb_y = mx + 44, y + 10
        draw.rectangle([cb_x, cb_y, cb_x + 16, cb_y + 16], outline="#555", width=1)
        if checked:
            draw.line([cb_x + 3, cb_y + 8, cb_x + 7, cb_y + 12, cb_x + 13, cb_y + 4], fill="#0f62fe", width=2)
        draw.text((mx + 100, y + 10), alias, fill="#161616", font=FONT_SM)
        draw.text((mx + 220, y + 10), address, fill="#525252", font=FONT_SM)
        draw.text((mx + 380, y + 10), model, fill="#525252", font=FONT_SM)
    draw.text((mx + 24, my + mh - 80), "2 robots selected", fill="#525252", font=FONT_SM)
    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")
    path = os.path.join(UPDATE_FLAGFILE_CONFIG_DIR, "02_create_task_step2_robots.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Update Flagfile Config: 03 --- Step 3: Configure Parameter (artifactId)
# ---------------------------------------------------------------------------
def page_update_flagfile_config_step3():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 3)
    draw.text((mx + 24, my + 110), "Step 3: Configure Parameters", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 132), "Task: Update Flagfile Config", fill="#525252", font=FONT_SM)
    draw.text((mx + 24, my + 148), "Parameters are rendered dynamically based on task type.", fill="#8d8d8d", font=FONT_SM)
    y = my + 180
    draw.text((mx + 44, y), "Flagfile config package *", fill="#161616", font=FONT_MD)
    draw.text((mx + 44, y + 22), "Select the flagfile config zip artifact to deploy.", fill="#525252", font=FONT_SM)
    draw_input(draw, (mx + 44, y + 46, mx + mw - 44, y + 74), placeholder="Search artifacts...")
    list_y = y + 88
    rows = [
        ("flagfile_config_v1.2.zip", "2.1 MB", True),
        ("flagfile_config_v1.1.zip", "2.0 MB", False),
        ("flagfile_config_test.zip", "1.9 MB", False),
    ]
    for name, size, selected in rows:
        bg = "#e5f0ff" if selected else "white"
        draw.rectangle([mx + 44, list_y, mx + mw - 44, list_y + 28], fill=bg, outline="#e0e0e0", width=1)
        draw.text((mx + 56, list_y + 6), name, fill="#161616", font=FONT_SM)
        draw.text((mx + mw - 110, list_y + 6), size, fill="#525252", font=FONT_SM)
        list_y += 30
    draw.text((mx + 44, list_y + 6), "Deploy target: /opt/cosmos/etc/rdconf/destiny_box", fill="#0f62fe", font=FONT_SM)
    draw.text((mx + 44, list_y + 24), "Overwrites same-named files and fixes ownership to cosmos:cosmos.", fill="#a8a8a8", font=FONT_SM)
    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")
    path = os.path.join(UPDATE_FLAGFILE_CONFIG_DIR, "03_create_task_step3_params.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Update Flagfile Config: 04 --- Step 4: Confirm and Create
# ---------------------------------------------------------------------------
def page_update_flagfile_config_step4():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 4)
    draw.text((mx + 24, my + 110), "Step 4: Confirm", fill="#161616", font=FONT_MD)
    fields = [
        ("Task Type", "Update Flagfile Config"),
        ("Target Robots", "AGV-01, AGV-02"),
        ("Flagfile config package", "flagfile_config_v1.2.zip (2.1 MB)"),
    ]
    fy = my + 160
    for label, value in fields:
        draw.text((mx + 24, fy), label + ":", fill="#525252", font=FONT_MD)
        draw.text((mx + 250, fy), value, fill="#161616", font=FONT_MD)
        fy += 40
    draw.text((mx + 24, fy + 10), "Are you sure you want to create this task?", fill="#161616", font=FONT_MD)
    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Create", bg="#0f62fe", fg="white")
    path = os.path.join(UPDATE_FLAGFILE_CONFIG_DIR, "04_create_task_step4_confirm.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------

# Upgrade Alpha1.9 Movebase: 01 --- Step 1: Select Task Type (Multi-robot)
# ---------------------------------------------------------------------------
def page_upgrade_alpha19_movebase_step1():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 1)
    draw.text((mx + 24, my + 110), "Step 1: Select Task Type", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 130), "The task type determines robot selection mode and parameters.", fill="#525252", font=FONT_SM)
    draw_input(draw, (mx + 24, my + 158, mx + mw - 24, my + 192), placeholder="Search task types...")
    types = [
        ("Upgrade Movebase", "Upgrade the Alpha2 Movebase software on selected robots.", "Multiple robots"),
        ("Upgrade Alpha1.9 Movebase", "Upgrade the Alpha1.9 Movebase software on selected robots.", "Multiple robots", True),
        ("Upgrade BUP", "Upgrade the BUP firmware on selected robots.", "Multiple robots"),
        ("Apply Alpha2 Map", "Apply an Alpha2 format map package.", "Multiple robots"),
        ("Update IoT Gateway Config", "Update iot-gateway configuration.", "Multiple robots"),
    ]
    for i, type_info in enumerate(types):
        name, desc, mode_label = type_info[0], type_info[1], type_info[2]
        selected = len(type_info) > 3 and type_info[3]
        y = my + 208 + i * 68
        draw.rectangle([mx + 24, y, mx + mw - 24, y + 56], fill="white", outline="#0f62fe" if selected else "#c6c6c6", width=2 if selected else 1)
        if selected:
            draw.ellipse([mx + 40, y + 16, mx + 56, y + 32], fill="#0f62fe")
        else:
            draw.ellipse([mx + 40, y + 16, mx + 56, y + 32], outline="#8d8d8d", width=1)
        draw.text((mx + 70, y + 8), name, fill="#161616", font=FONT_MD)
        draw.text((mx + 70, y + 26), desc[:76], fill="#525252", font=FONT_SM)
        draw.text((mx + 70, y + 40), f"Robot selection: {mode_label}", fill="#8d8d8d", font=FONT_SM)
    draw_button(draw, (mx + mw - 220, my + mh - 60, mx + mw - 120, my + mh - 28), "Cancel")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")
    path = os.path.join(UPGRADE_ALPHA19_MOVEBASE_DIR, "01_create_task_step1_type.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Upgrade Alpha1.9 Movebase: 02 --- Step 2: Select Robots (Multi, checkboxes)
# ---------------------------------------------------------------------------
def page_upgrade_alpha19_movebase_step2():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 2)
    draw.text((mx + 24, my + 110), "Step 2: Select Robots", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 130), "Task type: Upgrade Alpha1.9 Movebase (Multiple robots)", fill="#525252", font=FONT_SM)
    draw.text((mx + 24, my + 148), "Select one or more Alpha1.9 target robots to upgrade Movebase software.", fill="#525252", font=FONT_SM)
    draw_input(draw, (mx + 24, my + 174, mx + mw - 140, my + 208), placeholder="Search robots...")
    draw_button(draw, (mx + mw - 130, my + 174, mx + mw - 24, my + 208), "Sort")
    draw.rectangle([mx + 24, my + 228, mx + mw - 24, my + 260], fill="#f4f4f4", outline="#e0e0e0", width=1)
    draw.rectangle([mx + 40, my + 236, mx + 52, my + 248], fill="#0f62fe")
    draw.text((mx + 62, my + 234), "Select all robots", fill="#161616", font=FONT_SM)
    robots = [(True, "AGV-01", "192.168.1.101:22", "X100"), (True, "AGV-02", "192.168.1.102:22", "X100"), (False, "AGV-03", "robot-03.local:22", "X200")]
    for i, (checked, alias, address, model) in enumerate(robots):
        y = my + 268 + i * 44
        fill = "white" if i % 2 == 0 else "#fafafa"
        draw.rectangle([mx + 24, y, mx + mw - 24, y + 40], fill=fill, outline="#e0e0e0", width=1)
        cb_x, cb_y = mx + 44, y + 10
        draw.rectangle([cb_x, cb_y, cb_x + 16, cb_y + 16], outline="#555", width=1)
        if checked:
            draw.line([cb_x + 3, cb_y + 8, cb_x + 7, cb_y + 12, cb_x + 13, cb_y + 4], fill="#0f62fe", width=2)
        draw.text((mx + 100, y + 10), alias, fill="#161616", font=FONT_SM)
        draw.text((mx + 220, y + 10), address, fill="#525252", font=FONT_SM)
        draw.text((mx + 380, y + 10), model, fill="#525252", font=FONT_SM)
    draw.text((mx + 24, my + mh - 80), "2 robots selected", fill="#525252", font=FONT_SM)
    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")
    path = os.path.join(UPGRADE_ALPHA19_MOVEBASE_DIR, "02_create_task_step2_robots.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Upgrade Alpha1.9 Movebase: 03 --- Step 3: Configure Parameters
# ---------------------------------------------------------------------------
def page_upgrade_alpha19_movebase_step3():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 3)
    draw.text((mx + 24, my + 110), "Step 3: Configure Parameters", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 132), "Task: Upgrade Alpha1.9 Movebase", fill="#525252", font=FONT_SM)
    draw.text((mx + 24, my + 148), "Parameters are rendered dynamically based on task type.", fill="#8d8d8d", font=FONT_SM)
    y = my + 180
    draw.text((mx + 44, y), "Alpha1.9 Movebase package (.zip) *", fill="#161616", font=FONT_MD)
    draw.text((mx + 44, y + 22), "Select the Alpha1.9 offline package artifact to install.", fill="#525252", font=FONT_SM)
    draw_input(draw, (mx + 44, y + 46, mx + mw - 44, y + 74), placeholder="Search artifacts...")
    list_y = y + 88
    rows = [
        ("alpha1_9_movebase_offline_package-5.3.2148.zip", "856 MB", True),
        ("alpha1_9_movebase_offline_package-5.3.2000.zip", "842 MB", False),
    ]
    for name, size, selected in rows:
        bg = "#e5f0ff" if selected else "white"
        draw.rectangle([mx + 44, list_y, mx + mw - 44, list_y + 28], fill=bg, outline="#e0e0e0", width=1)
        draw.text((mx + 56, list_y + 6), name, fill="#161616", font=FONT_SM)
        draw.text((mx + mw - 110, list_y + 6), size, fill="#525252", font=FONT_SM)
        list_y += 30
    y2 = list_y + 12
    draw.text((mx + 44, y2), "Expected version *", fill="#161616", font=FONT_MD)
    draw.text((mx + 44, y2 + 22), "Compared with /opt/cosmos/etc/ota/version after reboot.", fill="#525252", font=FONT_SM)
    draw.rectangle([mx + 44, y2 + 46, mx + 240, y2 + 74], fill="white", outline="#8d8d8d", width=1)
    draw.text((mx + 54, y2 + 52), "5.3.2148", fill="#161616", font=FONT_SM)
    draw.text((mx + 44, y2 + 88), "Package is uploaded to /mnt/sdcard/offlineota; the robot reboots after installation.", fill="#a8a8a8", font=FONT_SM)
    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")
    path = os.path.join(UPGRADE_ALPHA19_MOVEBASE_DIR, "03_create_task_step3_params.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Upgrade Alpha1.9 Movebase: 04 --- Step 4: Confirm and Create
# ---------------------------------------------------------------------------
def page_upgrade_alpha19_movebase_step4():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 4)
    draw.text((mx + 24, my + 110), "Step 4: Confirm", fill="#161616", font=FONT_MD)
    fields = [
        ("Task Type", "Upgrade Alpha1.9 Movebase"),
        ("Target Robots", "AGV-01, AGV-02"),
        ("Alpha1.9 Movebase package", "alpha1_9_movebase_offline_package-5.3.2148.zip (856 MB)"),
        ("Expected version", "5.3.2148"),
    ]
    fy = my + 160
    for label, value in fields:
        draw.text((mx + 24, fy), label + ":", fill="#525252", font=FONT_MD)
        draw.text((mx + 250, fy), value, fill="#161616", font=FONT_MD)
        fy += 40
    draw.text((mx + 24, fy + 10), "Each robot will install the offline package, reboot, and verify the version.", fill="#161616", font=FONT_SM)
    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Create", bg="#0f62fe", fg="white")
    path = os.path.join(UPGRADE_ALPHA19_MOVEBASE_DIR, "04_create_task_step4_confirm.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

def page_blackbox_step1():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 120, 600, 560
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 1)
    draw.text((mx + 24, my + 110), "Step 1: Select Task Type", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 130), "The task type determines robot selection mode and parameters.", fill="#525252", font=FONT_SM)
    draw_input(draw, (mx + 24, my + 158, mx + mw - 24, my + 192), placeholder="Search task types...")
    types = [
        ("Upgrade BUP", "Upgrade the BUP firmware on selected robots.", "Multiple robots"),
        ("Collect BlackBox Logs", "Trigger BlackBox log collection and obtain the S3 download link.", "Multiple robots", True),
        ("Upgrade Movebase", "Upgrade the Movebase software on selected robots.", "Multiple robots"),
        ("Apply Alpha2 Map", "Apply an Alpha2 format map package.", "Multiple robots"),
        ("Update IoT Gateway Config", "Update iot-gateway configuration.", "Multiple robots"),
        ("Download Alpha2 Map", "Download the Alpha2 map package from the selected robot to a local directory.", "Single robot"),
    ]
    for i, type_info in enumerate(types):
        name, desc, mode_label = type_info[0], type_info[1], type_info[2]
        selected = len(type_info) > 3 and type_info[3]
        y = my + 208 + i * 68
        draw.rectangle([mx + 24, y, mx + mw - 24, y + 56], fill="white", outline="#0f62fe" if selected else "#c6c6c6", width=2 if selected else 1)
        if selected:
            draw.ellipse([mx + 40, y + 16, mx + 56, y + 32], fill="#0f62fe")
        else:
            draw.ellipse([mx + 40, y + 16, mx + 56, y + 32], outline="#8d8d8d", width=1)
        draw.text((mx + 70, y + 8), name, fill="#161616", font=FONT_MD)
        draw.text((mx + 70, y + 26), desc, fill="#525252", font=FONT_SM)
        draw.text((mx + 70, y + 40), f"Robot selection: {mode_label}", fill="#8d8d8d", font=FONT_SM)
    draw_button(draw, (mx + mw - 220, my + mh - 60, mx + mw - 120, my + mh - 28), "Cancel")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")
    path = os.path.join(BLACKBOX_DIR, "01_create_task_step1_type.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Blackbox Log Collection: 02 --- Step 2: Select Robots (Multi, checkboxes)
# ---------------------------------------------------------------------------
def page_blackbox_step2():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 100, 600, 650
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 2)
    draw.text((mx + 24, my + 110), "Step 2: Select Robots", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 130), "Task type: Collect BlackBox Logs (Multiple robots)", fill="#525252", font=FONT_SM)
    draw.text((mx + 24, my + 150), "Select target robots and/or enter device ids manually below.", fill="#525252", font=FONT_SM)
    draw_input(draw, (mx + 24, my + 174, mx + mw - 140, my + 208), placeholder="Search robots...")
    draw_button(draw, (mx + mw - 130, my + 174, mx + mw - 24, my + 208), "Sort")
    robots = [(True, "AGV-01", "192.168.1.101:22", "X100"), (False, "AGV-02", "192.168.1.102:22", "X100"), (False, "AGV-03", "robot-03.local:22", "X200")]
    draw.rectangle([mx + 24, my + 228, mx + mw - 24, my + 260], fill="#f4f4f4", outline="#e0e0e0", width=1)
    draw.rectangle([mx + 40, my + 236, mx + 52, my + 248], fill="#0f62fe")
    draw.line([mx + 44, my + 240, mx + 47, my + 244, mx + 52, my + 236], fill="white", width=2)
    draw.text((mx + 62, my + 234), "Select all robots", fill="#161616", font=FONT_SM)
    for i, (checked, alias, address, model) in enumerate(robots):
        y = my + 268 + i * 44
        fill = "white" if i % 2 == 0 else "#fafafa"
        draw.rectangle([mx + 24, y, mx + mw - 24, y + 40], fill=fill, outline="#e0e0e0", width=1)
        cb_x, cb_y = mx + 44, y + 10
        if checked and i == 0:
            draw.rectangle([cb_x, cb_y, cb_x + 16, cb_y + 16], fill="#0f62fe")
            draw.line([cb_x + 4, cb_y + 8, cb_x + 7, cb_y + 12, cb_x + 12, cb_y + 4], fill="white", width=2)
        else:
            draw.rectangle([cb_x, cb_y, cb_x + 16, cb_y + 16], outline="#8d8d8d", width=1)
        draw.text((mx + 100, y + 10), alias, fill="#161616", font=FONT_SM)
        draw.text((mx + 220, y + 10), address, fill="#525252", font=FONT_SM)
        draw.text((mx + 380, y + 10), model, fill="#525252", font=FONT_SM)
    draw.text((mx + 24, my + 404), "1 robot selected", fill="#525252", font=FONT_SM)

    # Manual device id input (device ids collected without SSH)
    draw.line([mx + 24, my + 432, mx + mw - 24, my + 432], fill="#e0e0e0", width=1)
    draw.text((mx + 24, my + 446), "Device IDs", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 466), "Optional. Enter one device id per line (no SSH query).", fill="#525252", font=FONT_SM)
    draw.rectangle([mx + 24, my + 488, mx + mw - 24, my + 566], fill="white", outline="#8d8d8d", width=1)
    draw.text((mx + 36, my + 498), "MANUAL-DID-1", fill="#161616", font=FONT_SM)
    draw.text((mx + 36, my + 518), "MANUAL-DID-2", fill="#161616", font=FONT_SM)
    draw.text((mx + 24, my + 576), "2 device ids entered", fill="#525252", font=FONT_SM)

    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")
    path = os.path.join(BLACKBOX_DIR, "02_create_task_step2_robots.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Blackbox Log Collection: 03 --- Step 3: Configure Params (region + processes)
# ---------------------------------------------------------------------------
def page_blackbox_step3():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 90, 640, 620
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 3)
    draw.text((mx + 24, my + 108), "Step 3: Configure Parameters", fill="#161616", font=FONT_MD)
    draw.text((mx + 24, my + 130), "Task: Collect BlackBox Logs", fill="#525252", font=FONT_SM)

    y = my + 168
    draw.text((mx + 44, y), "Region *", fill="#161616", font=FONT_MD)
    draw.rectangle([mx + 44, y + 22, mx + 220, y + 52], fill="white", outline="#8d8d8d", width=1)
    draw.text((mx + 52, y + 28), "cn", fill="#161616", font=FONT_SM)
    draw.text((mx + 190, y + 28), "\u25bc", fill="#161616", font=FONT_SM)

    y = y + 76
    draw.text((mx + 44, y), "Processes *", fill="#161616", font=FONT_MD)
    draw.text((mx + 44, y + 22), "Select one or more robot processes whose logs should be collected.", fill="#525252", font=FONT_SM)
    procs = [
        "algorithm", "assisted_teleops", "charging_external_device",
        "cleaning_external_device", "cosmos_update_engine",
        "emergency_stop_device", "gadgetman", "handle_device",
        "holter", "lifting_external_device", "motion_controller_server",
        "solorc", "vrs",
    ]
    row_h = 30
    for i, name in enumerate(procs):
        py = y + 50 + i * row_h
        cb_x, cb_y = mx + 48, py + 7
        if name in ("gadgetman", "solorc"):
            draw.rectangle([cb_x, cb_y, cb_x + 16, cb_y + 16], fill="#0f62fe")
            draw.line([cb_x + 4, cb_y + 8, cb_x + 7, cb_y + 12, cb_x + 12, cb_y + 4], fill="white", width=2)
        else:
            draw.rectangle([cb_x, cb_y, cb_x + 16, cb_y + 16], outline="#8d8d8d", width=1)
        draw.text((mx + 76, py + 2), name, fill="#161616", font=FONT_SM)

    draw.text((mx + 44, my + mh - 96), "2 selected", fill="#525252", font=FONT_SM)
    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Next", bg="#0f62fe", fg="white")
    path = os.path.join(BLACKBOX_DIR, "03_create_task_step3_params.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Blackbox Log Collection: 04 --- Step 4: Confirm and Create
# ---------------------------------------------------------------------------
def page_blackbox_step4():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 300, 150, 600, 500
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Create Task", fill="#161616", font=FONT_LG)
    draw_step_indicator(draw, mx, my + 60, ["Type", "Robots", "Params", "Confirm"], 4)
    draw.text((mx + 24, my + 110), "Step 4: Confirm", fill="#161616", font=FONT_MD)
    fields = [
        ("Task Type", "Collect BlackBox Logs"),
        ("Target Robots", "AGV-01 (192.168.1.101:22)"),
        ("Manual Device IDs", "MANUAL-DID-1, MANUAL-DID-2"),
        ("Region", "cn"),
        ("Processes", "gadgetman,solorc"),
    ]
    fy = my + 160
    for label, value in fields:
        draw.text((mx + 24, fy), label + ":", fill="#525252", font=FONT_MD)
        draw.text((mx + 200, fy), value, fill="#161616", font=FONT_MD)
        fy += 40
    draw.text((mx + 24, fy + 10), "Are you sure you want to create this task?", fill="#161616", font=FONT_MD)
    draw_button(draw, (mx + mw - 320, my + mh - 60, mx + mw - 220, my + mh - 28), "Back")
    draw_button(draw, (mx + mw - 110, my + mh - 60, mx + mw - 24, my + mh - 28), "Create", bg="#0f62fe", fg="white")
    path = os.path.join(BLACKBOX_DIR, "04_create_task_step4_confirm.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Blackbox Log Collection: 05 --- Task Result Details (S3 download link)
# ---------------------------------------------------------------------------
def page_blackbox_result_details():
    W, H = 1200, 800
    img = Image.new("RGB", (W, H), "#f4f4f4")
    draw = ImageDraw.Draw(img)
    page_tasks_list()
    draw.rectangle([0, 0, W, H], fill="#00000080")
    mx, my, mw, mh = 250, 90, 700, 620
    draw.rectangle([mx, my, mx + mw, my + mh], fill="white", outline="#c6c6c6", width=1)
    draw.text((mx + 24, my + 20), "Task Result Details", fill="#161616", font=FONT_LG)
    draw.text((mx + 24, my + 66), "Task: Collect BlackBox Logs    Robots: AGV-01    State: COMPLETED", fill="#525252", font=FONT_MD)

    fields = [
        ("done", "true"),
        ("deviceId", "M000000000000"),
        ("region", "cn"),
        ("processNames", "gadgetman, solorc"),
        ("cloudTaskID", "2026-0907-1030"),
        ("blackBoxTaskID", "2026-0907-1030_M000000000000"),
        ("s3Url", "s3://blackbox-report-context-fws-cn-cn-northwest-1/2026-0907-1030/M000000000000/M000000000000.zip"),
        ("s3LsCommand", "aws s3 --profile blackbox-cn-northwest-1 ls s3://blackbox-report-...zip"),
        ("s3CpCommand", "aws s3 --profile blackbox-cn-northwest-1 cp s3://blackbox-report-...zip ."),
    ]
    fy = my + 100
    draw.rectangle([mx + 24, fy, mx + mw - 24, fy + 34], fill="#e0e0e0")
    draw.text((mx + 36, fy + 9), "collect_logs", fill="#161616", font=FONT_MD)
    fy += 44
    for label, value in fields:
        draw.text((mx + 36, fy + 4), label, fill="#525252", font=FONT_SM)
        draw.text((mx + 180, fy + 4), value, fill="#161616", font=FONT_SM)
        if value.startswith("s3://") or value.startswith("aws s3"):
            draw_button(draw, (mx + mw - 140, fy, mx + mw - 40, fy + 24), "Copy", bg="#e0e0e0", fg="#161616")
        fy += 34
    path = os.path.join(BLACKBOX_DIR, "05_task_result_details.png")
    img.save(path)
    print(f"Saved {os.path.relpath(path, BASE_DIR)}")

# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
if __name__ == "__main__":
    if sys.argv[1:] in ([], ["--navigation"], ["--robot-visualization"]):
        page_robot_navigation()
    if sys.argv[1:] == ["--navigation"]:
        raise SystemExit(0)
    if sys.argv[1:] == ["--robot-visualization"]:
        page_robots_grid_view()
        page_robots_list_view()
        page_robot_visualization_direct_connected()
        page_robot_visualization_tunnel_connected()
        page_robot_visualization_tunnel_disconnected()
        page_robot_visualization_mobile()
        raise SystemExit(0)

    # Solution Management
    page_solution_selector()
    page_create_solution()
    page_delete_solution_confirm()
    page_main_workspace()
    page_export_progress()
    page_import_modal_select()
    page_import_conflict_modal()
    page_import_progress()

    # Robots (sub-module of Solution Management)
    page_robots_grid_view()
    page_robots_list_view()
    page_add_robot_modal()
    page_robot_detail_modal()
    page_robot_power_confirm_modal()
    page_robot_diagnostics_modal()
    page_robot_visualization_direct_connected()
    page_robot_visualization_tunnel_connected()
    page_robot_visualization_tunnel_disconnected()
    page_robot_visualization_mobile()
    page_robot_csv_actions()
    page_robot_csv_import_select()
    page_robot_csv_import_result()
    page_robot_csv_export()

    # Tasks (sub-module of Solution Management)
    page_tasks_list()
    page_create_task_step1()
    page_create_task_step2()
    page_create_task_step3()
    page_create_task_step4()
    page_delete_task_confirm()
    page_deploy_applet_engine_config_step3()
    page_set_thresholds_step3_params()
    page_configure_robot_network_step3_params()

    # Download Alpha2 Map (sub-module, special task)
    page_download_alpha2_map_step1()
    page_download_alpha2_map_step2()
    page_download_alpha2_map_step3()
    page_download_alpha2_map_step4()

    # App Installation (sub-module, special task)
    page_app_install_step1()
    page_app_install_step2()
    page_app_install_step3()
    page_app_install_step4()
    page_install_deb_step1()
    page_install_deb_step2()
    page_install_deb_step3()
    page_install_deb_step4()
    page_blackbox_step1()
    page_blackbox_step2()
    page_blackbox_step3()
    page_blackbox_step4()
    page_blackbox_result_details()

    # Update Algorithm Config (sub-module, special task)
    page_update_algorithm_config_step1()
    page_update_algorithm_config_step2()
    page_update_algorithm_config_step3()
    page_update_algorithm_config_step4()

    # Update VRS Config (sub-module, special task)
    page_update_vrs_config_step1()
    page_update_vrs_config_step2()
    page_update_vrs_config_step3()
    page_update_vrs_config_step4()

    # Update Flagfile Config (sub-module, special task)
    page_update_flagfile_config_step1()
    page_update_flagfile_config_step2()
    page_update_flagfile_config_step3()
    page_update_flagfile_config_step4()

    # Upgrade Alpha1.9 Movebase (sub-module, special task)
    page_upgrade_alpha19_movebase_step1()
    page_upgrade_alpha19_movebase_step2()
    page_upgrade_alpha19_movebase_step3()
    page_upgrade_alpha19_movebase_step4()

    # Artifact Management
    page_artifact_manager()
    page_artifact_selector()
    page_artifact_detail()
    page_delete_artifact_modal()

    # System Logs
    page_system_logs_main()
    page_system_logs_entry_detail()
    page_system_logs_bundle_download()

    print(f"\nAll UI sketches generated in {BASE_DIR}")

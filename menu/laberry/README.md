# Laberry Cafe menu: layered PSD files

`psd/` holds 8 pages, each A4 at 300 dpi (2480 × 3508 px, RGB), ready for print:

| File | Page |
|---|---|
| laberry_menu_01_cover.psd | Cover (logo, LABERRY, CAFE \| PASTRIES) |
| laberry_menu_02_quote.psd | "One Bite Many Expressions" |
| laberry_menu_03_tea_coffee.psd | Tea, Black Tea Pot, Coffee |
| laberry_menu_04_juice_shakes.psd | Fresh Juice, Fresh Fruit Shake, Special Shake |
| laberry_menu_05_dryfruits_falooda_desserts.psd | Dry Fruits, Mixed Dry Fruits, Falooda, Desserts |
| laberry_menu_06_bobba_frappe_mojito.psd | Bobba Live, Frappe, Mojito |
| laberry_menu_07_starters_momos_loaded_burger.psd | Starters, Momos, Loaded, Burger |
| laberry_menu_08_wrap_sandwich_club_pizza.psd | Wrap, Sandwich, Club, Pizza |

## Layers
Each page has these groups: **Background** (solid colour + doodle pattern), **Frame**, **Illustrations**, and one group per section.
A section group holds the badge, the title, and three layers for each item: the name, the leader line and the price.
Every element is its own transparent layer, so you can move, recolour or delete it.
Text layers are pixel layers: to change a word in Photoshop, hide the layer and type over it with the Type tool.
Fonts: Roboto Slab Bold (titles), Montserrat Medium (items) and Great Vibes (script), all in `fonts/` under the SIL Open Font License.

## Change prices or items quickly
Edit `menu.json`, then run:
```
pip install pillow psd-tools numpy
python3 menu/laberry/build_menu.py
```
All PSDs and the JPG previews in `preview/` are rebuilt.

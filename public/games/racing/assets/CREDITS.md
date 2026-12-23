# Time Trial assets

## Tires

The [Hoosier 2026 tire catalog](https://www.hoosiertire.com/hubfs/2026%20Spec%20Tire%20Catalog.pdf?hsLang=en#page=17) lists tread widths for Formula SAE slicks.
The model uses 7 inches for SN3 (size 20.5 × 7-13) and 7.3 inches for SN4 and SN5 (size 16 × 7.5-10).
The model estimates how much of each tread touches each surface. It assumes uniform pressure across the tread.

## Mapped layouts

The [route database](./courses.js) contains the scaled track, pit lane, and terrain samples for the three mapped layouts.
The route data are © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
The source routes are [Spa](https://www.openstreetmap.org/relation/284560), [Monza](https://www.openstreetmap.org/relation/284565), and [Donington](https://www.openstreetmap.org/relation/51165).

The game scales the horizontal distances and heights to keep the short laps.
It smooths the centerlines and makes room for the cars at the tightest turns and pit walls.
The game uses terrain samples to estimate the road grades. It filters local noise and corrects two crossings at Monza.
The data do not specify pavement camber.

* Spa uses [Relief de la Wallonie – Modèle Numérique de Terrain (MNT) 2021-2022](https://geoportail.wallonie.be/catalogue/a004e570-99d6-4fe5-b83d-49b774409278.html).
  Service public de Wallonie (SPW), January 23, 2024. [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
* Monza uses [5m Resolution Digital Terrain Model for Italy, version 1.3](https://doi.org/10.5281/zenodo.24009736).
  Mario Panza, Marina Muto, Mauro Rossi, Massimiliano Alvioli, Giulio Iovine, and Ivan Marchesini, GEO-CNR, 2026.
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
* Donington uses the [1 m LIDAR Composite Digital Terrain Model](https://environment.data.gov.uk/dataset/13787b9a-26a4-4775-8523-806d13af58fc).
  © Environment Agency copyright and/or database right 2022. All rights reserved.
  Contains public sector information licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).
  [Rebalance Earth](https://source.coop/rebalance-earth/ea-dem) converted the data to Cloud Optimized GeoTIFF.

## Materials and skies

The circuit uses [CC0 assets from Poly Haven](https://polyhaven.com/license).
The sky textures contain the upper part of each panorama.
The reflection maps use the full panoramas. The renderer restores their light levels.

| File | Source |
| --- | --- |
| `alpine.webp`, `ridgeline.webp` | [Alps Field](https://polyhaven.com/a/alps_field) |
| `meadow.webp` | [Kloofendal 48d Partly Cloudy (Pure Sky)](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) by Greg Zaal and Jarod Guest |
| `sky.webp` | [Evening Road 01 Pure Sky](https://polyhaven.com/a/evening_road_01_puresky) |
| `dusk.webp` | [Industrial Sunset 02 Pure Sky](https://polyhaven.com/a/industrial_sunset_02_puresky) |
| `cumulus.webp` | [Kloofendal 38d Partly Cloudy (Pure Sky)](https://polyhaven.com/a/kloofendal_38d_partly_cloudy_puresky) by Greg Zaal and Jarod Guest |
| `overcast.webp` | [Overcast Soil (Pure Sky)](https://polyhaven.com/a/overcast_soil_puresky) by Sergej Majboroda and Jarod Guest |
| `amber.webp` | [Belfast Sunset (Pure Sky)](https://polyhaven.com/a/belfast_sunset_puresky) by Dimitrios Savva, Greg Zaal and Jarod Guest |
| `twilight.webp` | [Cedar Bridge Sunset 2](https://polyhaven.com/a/cedar_bridge_sunset_2) by Dario Barresi |
| `pit-sunset.webp` | [Zwartkops Start Sunset](https://polyhaven.com/a/zwartkops_start_sunset) |
| `track-overcast.webp` | [Zwartkops Straight Afternoon](https://polyhaven.com/a/zwartkops_straight_afternoon) with the Overcast Soil sky |
| `track-amber.webp` | [Zwartkops Start Sunset](https://polyhaven.com/a/zwartkops_start_sunset) with the Belfast Sunset sky |
| `track-twilight.webp` | [Zwartkops Straight Afternoon](https://polyhaven.com/a/zwartkops_straight_afternoon) with the Cedar Bridge sky and lights from [Rooftop Night](https://polyhaven.com/a/rooftop_night) by Greg Zaal |
| `track-day.webp` | [Zwartkops Curve Afternoon](https://polyhaven.com/a/zwartkops_curve_afternoon) |
| `avenue.webp` | [Tree Lined Driveway](https://polyhaven.com/a/tree_lined_driveway) |
| `grass.webp` | [Grass Ground](https://polyhaven.com/a/grass_ground) and [Grass 006](https://ambientcg.com/view?id=Grass006) from [ambientCG (CC0)](https://docs.ambientcg.com/license/) |
| `dirt.webp` | [Dirt](https://polyhaven.com/a/dirt) by Charlotte Baglioni |
| `field.webp` | Color, occlusion, and elevation from [Aerial Grass Rock](https://polyhaven.com/a/aerial_grass_rock) by Rob Tuytel |
| `concrete.webp` | Height, roughness, and color from [Concrete Wall 009](https://polyhaven.com/a/concrete_wall_009) by Charlotte Baglioni |
| `stone.webp` | [Aerial Rocks 02](https://polyhaven.com/a/aerial_rocks_02) |
| `sandstone.webp` | [Worn Rock Natural 01](https://polyhaven.com/a/worn_rock_natural_01) by Dimitrios Savva and Rob Tuytel |
| `plants.js` | Branches from [Jacaranda Tree](https://polyhaven.com/a/jacaranda_tree) and [Tree Small 02](https://polyhaven.com/a/tree_small_02) by Rico Cilliers |
| `plants.js` | [Fir Tree 01](https://polyhaven.com/a/fir_tree_01) and [Pine Tree 01](https://polyhaven.com/a/pine_tree_01) by Rob Tuytel and Rico Cilliers |
| Oak and maple bark | [Jolcham Oak Bark 01](https://polyhaven.com/a/jolcham_oak_bark_01) and [Trident Maple Bark](https://polyhaven.com/a/trident_maple_bark) by Charlotte Baglioni |
| Fir and pine bark | [Knotted Pine Bark](https://polyhaven.com/a/knotted_pine_bark) and [Pine Bark](https://polyhaven.com/a/pine_bark) by Dimitrios Savva |
| `asphalt.webp`, `asphalt-normal.webp` | [Clean Asphalt](https://polyhaven.com/a/clean_asphalt) and [Asphalt Pit Lane](https://polyhaven.com/a/asphalt_pit_lane) |
| `damp.webp` | Height and roughness from [Clean Asphalt](https://polyhaven.com/a/clean_asphalt) with a custom water distribution map |
| `gauntlet.webp`, `gauntlet-relief.webp`, `sleeve.webp`, `sleeve-folds.webp` | [Bi Stretch](https://polyhaven.com/a/bi_stretch) and [Scuba Suede](https://polyhaven.com/a/scuba_suede) |

The tree models have new roots, branches, and foliage. The game uses the fork of a jacaranda for the oak.
The [Birch Tree](https://vinish.dev/free-3d-models/trees) by [vinish.dev](https://vinish.dev/free-3d-models/) uses [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
This adaptation changes the trunk and branches, adds new twigs, replaces the foliage, and includes three levels of detail.
[Birch Bark 01](https://www.cgbookcase.com/textures/birch-bark-01) by Dorian Zgraggen uses CC0.

The mountains at Ridge use [U.S. Geological Survey elevation data](https://www.usgs.gov/3d-elevation-program).
The source is the [North Cascades elevation tile](https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/13/TIFF/current/n49w122/USGS_13_n49w122.tif) at one-third arc-second resolution.
The game adapts the heights and the layout for the fictional circuit. It adds rock, snow, vegetation, and light.

The terrain maps for Spa, Donington, Monza, and Michigan use [Copernicus elevation data](https://registry.opendata.aws/copernicus-dem/) and [ESA WorldCover 2021](https://esa-worldcover.org/en/data-access).
The `*-hills.webp` files adapt the scale, elevation, direction, vegetation, and light for each course.
They show the regional landscape at the scale of the game.

The [Michigan infield photograph by tequilamike](https://commons.wikimedia.org/wiki/File:Infield_and_front_stretch_grandstand.jpg) shows the dark glass and the exposed stairs at the end of the press box.

[Copernicus elevation data license](https://dataspace.copernicus.eu/sites/default/files/media/files/2025-06/copernicus_contributing_mission_data_access_v2_cop_dem_licenses.pdf#page=23)

> produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.

[WorldCover 2021 v200](https://doi.org/10.5281/zenodo.7254221) uses [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

> © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium

The spectator models and textures use [HSRD-100 by Digital Reality Lab](https://www.digitalrealitylab.com/3d-human-datasets/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), modified.
The [source scans](https://huggingface.co/datasets/digitalrealitylab/HSRD-100) have new texture coordinates, seated poses, clothing colors, and motion.
The models in `visitors.js` use three mesh resolutions, one color atlas (`visitors.webp`), and one hair mask (`hair.webp`).
The caps, ear defenders, and glasses fit each head. Each cap has a shadow on the scan.
The file `footprints.webp` contains contact shadows from the five crew scans.

The glove mesh in `glove.js` uses the [anatomical hand from Innerscene and MakeHuman](https://www.innerscene.com/tools/library/3d-parts/posable-anatomical-right-hand-f6098b4f) under CC0.
The game uses a new pose, a fitted fabric shell, and a custom pattern for the gloves.

The wheel face and grain maps use [Carbon Fiber by GenPBR](https://genpbr.com/materials/carbon-fiber) under CC0.
The wheel labels and trim follow the control positions on the 3D model.

The guardrails use [Galvanized Steel 01 from cgbookcase](https://www.cgbookcase.com/textures/galvanized-steel-01) under CC0.
The maps in `rail.webp` and `zinc.webp` include the panel seams, fasteners, and road dirt.
The original texture in `padding.webp` includes four padded panels with seams, handles, and wear marks.

The SN5 steering model uses [Berkeley's front suspension coordinates](https://github.com/Formula-Electric-Berkeley/dynamics_master/blob/3af934911e1056863cb6ae095a095ff55298a724/SN5/SN5_Global_Variables.txt#L1-L48).
Simulation and Damp track use estimated wheel angles and a progressive steering stop.
The original steering settings remain available in Original mode.

The Roggia gantry and the Parabolica stand are original models for [Monza](https://www.monzanet.it/en/circuit/).
They use the corner names from the circuit guide. Their dimensions and details are estimates.

GPT Image made the vehicle previews from the supplied Berkeley car photos.
It made the weathered concrete in `banking.webp` for the old Monza circuit.
It made the woven fabric in `canopy.webp` for the Michigan paddock.
It made `woodland.webp` for the distant slopes at Spa. The trees near the road have separate 3D models.
It also made the tool panels in `tool-board.webp` and the twig textures in the `*-sprays.webp` files.
The surface detail in `paint.webp` comes from a GPT Image texture. The curb shader uses it for paint loss and relief.
The helmet contains a 3D model with a texture of a fictional adult driver from GPT Image.

The stereo recordings use [CC0](https://creativecommons.org/publicdomain/zero/1.0/).
The files `grandstand.mp3` and `cheer.mp3` use [Football stadium](https://freesound.org/people/BeeProductive/sounds/395592/) by BeeProductive.
The file `open-air.mp3` uses [Open field winds](https://freesound.org/people/nickmaysoundmusic/sounds/523374/) by nickmaysoundmusic.
The file `light-rain.mp3` uses [Light Rain on Umbrella Canvas](https://freesound.org/people/Colonnades/sounds/760054/) by Colonnades.
The game uses filtered excerpts with new levels and crossfades.

[Barlow and Barlow Condensed](https://github.com/jpt/barlow) use the SIL Open Font License.
See [barlow-OFL.txt](barlow-OFL.txt) and [barlow-condensed-OFL.txt](barlow-condensed-OFL.txt).

# OBS Studio visual-effects plugin ecosystem (for a Melee tournament stream on OBS 33.0.1, Windows)

Research date: 2026-11-20. Primary sources were the plugins' GitHub READMEs and their obsproject.com forum resource and update pages. Version numbers and dates come from those update pages as fetched today. Where a page gave only a relative date ("Sunday"), that is noted.

## What each installed plugin adds, current version, and OBS 31/32/33 compatibility

### Takeaway
Every FiniteSingularity plugin the user has (Composite Blur, Advanced Masks, Stroke Glow Shadow, Retro Effects, Noise) shipped an **OBS 33 build in Oct 2026**. These now come as **two separate downloads**: an "OBS33" build and an "OBS30-32"/"Legacy" build. A plugin installed before the OBS 33 upgrade may be the wrong build. Exeldro's actively maintained plugins (Shaderfilter 2.6.1, 3D Effect 0.1.5, Time Warp Scan 0.1.8, Move 3.2.2) were updated for OBS 33 in Oct–Nov 2026. **Gradient Source (Jun 2023), Recursion Effect (Jan 2024) and Pixel Art 0.0.4 have no OBS 33-era update.** OBS 33 is expected to mark them "Legacy", and a secondary source says Legacy plugins stop loading in OBS 34.

### Cited Findings

**OBS 33 plugin changes (context for every plugin below)**
- OBS 33 has a plugin manager that marks older-structured plugins as "Legacy". The source calls this "essentially an expiration date warning": Legacy support ends with OBS 34.0, "expected mid-2027", after which such plugins "will simply no longer load." Third-party plugins now go in `C:\ProgramData\obs-studio\plugins`, each with its own module and data folder. — [informatecdigital: Plugin compatibility in OBS Studio 33](https://informatecdigital.com/en/Plugin-compatibility-in-OBS-Studio-33/) (secondary source; treat dates with caution)
- The same source says OBS 33 moves the browser source's Chromium Embedded Framework from 127 to 150. It adds that large jumps "can break complex overlays", and that Windows can crash when the plugin path contains Unicode characters, for example in the username. — [informatecdigital](https://informatecdigital.com/en/Plugin-compatibility-in-OBS-Studio-33/)
- A French report says OBS 33 drops FFmpeg 6.x/7.x and Qt 6.4–6.9. This is why plugins need separate OBS 33 builds. — [next.ink](https://next.ink/brief-article/obs-studio-33-revoit-completement-sa-gestion-des-plugins/) (via search snippet)
- Exeldro's Move 3.2.2 and 3D Effect 0.1.5 both list "new OBS 33 plugin folder structure" in their changelogs. — [Move](https://obsproject.com/forum/resources/move.913/), [3D Effect](https://obsproject.com/forum/resources/3d-effect.1692/)

**obs-shaderfilter (Exeldro)**
- Current version **2.6.1, released Oct 24, 2026**: "Added OBS 33 support", GIF support, a periodic glitch shader, tooltip annotations, improved mod conversion, and a fix for `zoom_blur_transition.shader` on OpenGL. The forum listing gives the minimum OBS as 28.0.0. — [forum updates](https://obsproject.com/forum/resources/obs-shaderfilter.1736/updates), [forum overview](https://obsproject.com/forum/resources/obs-shaderfilter.1736/)
- Recent history:
  - 2.6.0 (Dec 27, 2025): `audio_peak`/`audio_magnitude` uniforms, plus 3D panel, zoom blur transition, displacement map, normal map, noise, quadrilateral crop and audio examples.
  - 2.5.1 (Jul 12, 2025): fixed dynamic vertex shaders for OBS 31.1.
  - 2.5.0 (May 19, 2025): **Move filter transition support** and previous-texture options.
  - 2.4.0 (Jan 2025): `elapsed_time_show/active/enable`, plus `3d_swap_transition`, `diffuse_transition`, clock shaders and others.
  - 2.3.0 (Mar 2024): a "shader convert button".
  — [forum updates](https://obsproject.com/forum/resources/obs-shaderfilter.1736/updates)
- Free and open source, GPL. It appears as the filter "User-defined shader" in a source's Filters. — [GitHub README](https://github.com/exeldro/obs-shaderfilter)

**Composite Blur (FiniteSingularity)**
- Current version **1.6.1, released Oct 24, 2026**. It fixed the Windows installer that broke in 1.6.0 (Oct 15, 2026), which added OBS 33 compatibility. Windows and Linux have separate builds for OBS 33 and OBS 30–32; macOS has one build for 30–33. It **requires OBS 30+**. — [forum updates](https://obsproject.com/forum/resources/composite-blur.1780/updates)
- 1.5.0 (Feb 27, 2025) added:
  - Pixelate shapes: Voronoi (animatable), Rhomboid and Triakis.
  - A Gaussian "Vector" blur type.
  - A zoom-blur radius of no influence at the center.
  - Fractional Dual Kawase sizes.
  - A new **Temporal** blur algorithm that blends frames based on motion.

  1.5.2 (Jul 23, 2025) added Move transition support and fixed mask sources not loading after a restart. — [forum updates](https://obsproject.com/forum/resources/composite-blur.1780/updates)

**Advanced Masks (FiniteSingularity)**
- Current version **1.6.1, released Oct 24, 2026**. It fixed the installer for 1.6.0 (Oct 13, 2026), which added OBS 33. **On Windows, files labelled "legacy" are for OBS 30–32 and unlabelled files are for OBS 33.** It requires OBS 30+. — [forum updates](https://obsproject.com/forum/resources/advanced-masks.1856/updates)
- 1.5.4 (Aug 2, 2025) fixed star masks sometimes not loading on OBS 31. 1.5.2 (Jun 19, 2025) added Move transition support for the rectangle mask and fixed group source masks not loading on OBS 31.1. — [forum updates](https://obsproject.com/forum/resources/advanced-masks.1856/updates)

**Stroke Glow Shadow (FiniteSingularity)**
- Current version **1.6.1, released Oct 28, 2026**, adds "OBS 33 Support". Windows has an OBS33 installer and an OBS30-32 installer. It only supports OBS 30+. 1.5.3 (Nov 7, 2025) fixed source fills not loading at startup. — [forum updates](https://obsproject.com/forum/resources/stroke-glow-shadow.1800/updates)
- 1.5.0 (Feb 24, 2025) was a breaking change: **default glow and shadow intensity was halved**. It also added:
  - a new stroke algorithm
  - contour effects
  - manual and auto padding
  - a threshold alpha setting for translucent sources
  - automatic sRGB/linear handling
  - a fix for a significant memory leak

  1.5.1 noted a known issue: "translucent sources get slightly darker with the filter." — [forum updates](https://obsproject.com/forum/resources/stroke-glow-shadow.1800/updates)

**Retro Effects (FiniteSingularity)**
- Current version **1.1.1**, an installer bugfix last updated Oct 24, 2026; first released Jul 3, 2024. **For OBS 30–32 use the "Legacy" installers; for OBS 33 use the normal installer.** OBS 28/29 need v1.0.3. — [forum resource](https://obsproject.com/forum/resources/retro-effects.1972/)

**Noise (FiniteSingularity)**
- Latest version **1.1.1** adds OBS 33 support and requires OBS 30+. There are separate OBS33 and OBS30–32 downloads, for example `obs-noise-1.1.1-OBS33-windows-installer.zip`. — [forum resource](https://obsproject.com/forum/resources/noise.1916), via search summary
- It adds a **Noise Source**, a dynamic fractal noise texture with 5 noise types and presets, and a **noise displacement filter** that displaces a source's pixels. — [forum resource](https://obsproject.com/forum/resources/noise.1916); [Debian README](https://sources.debian.org/src/obs-noise/1.0.0-3/README.md)

**3D Effect (Exeldro)**
- Version **0.1.5**, updated in the week of this research: "Add shear transform effect" and OBS 33 Windows folder structure. 0.1.4 added Move filter transition support. 0.1.3 fixed rendering sources larger than the target. Minimum OBS 28. — [forum resource](https://obsproject.com/forum/resources/3d-effect.1692/)
- Known user reports:
  - a pixelated white border on Spout2 sources in 0.1.4
  - requests for anti-aliasing or supersampling
  - blending modes inside a Group misbehaving when 3D Effect is on the Group
  - the 3D angle jumping during transitions instead of animating

  — [forum resource](https://obsproject.com/forum/resources/3d-effect.1692/); [3D Effect thread](https://obsproject.com/forum/threads/3d-effect.165154/page-4)

**Time Warp Scan (Exeldro)**
- Version **0.1.8**, updated Oct 24, 2026. — [Exeldro author page](https://obsproject.com/forum/resources/authors/exeldro.128836/)
- Reviewers describe options for speed, colour, line thickness and rotation. Rated 4.80 from 10 ratings. — [forum resource](https://obsproject.com/forum/resources/time-warp-scan.1167)

**Gradient Source (Exeldro)**
- Version **0.3.2, last updated Jun 22, 2023**. — [Exeldro author page 2](https://obsproject.com/forum/resources/authors/exeldro.128836/?page=2)

**Recursion Effect (Exeldro)**
- Version **0.1.0, last updated Jan 8, 2024**. — [Exeldro author page 2](https://obsproject.com/forum/resources/authors/exeldro.128836/?page=2)
- Users report it needs a source with transparent areas, for example a webcam that is chroma-keyed or background-removed first. One reported an occasional ghost frame from a previous loop. — [forum resource](https://obsproject.com/forum/resources/recursion-effect.1008)

**Pixel Art (dsp-stanky, not Exeldro)**
- Version **0.0.4**, minimum OBS 28. It is a filter that downscales a source, with a Dithering section and a Color Count setting. — [forum resource](https://obsproject.com/forum/resources/pixel-art.1789/), via search summary

**Background Removal (royshil, "obs-backgroundremoval")**
- **Latest stable release is 1.4.1** (26 Jul, presumably 2026): OpenCV 5 compatibility and Debian packaging.
- **1.5.0 (30 Aug) is a pre-release that "requires OBS 32+"** and "fixes GPU support again".
- **1.4.0 is flagged by the maintainers** as having "critical issues for video quality".
- Earlier releases:
  - 1.3.3 brought back Windows GPU builds (`-gpu` suffix), reworked TensorRT on Windows and added a mask expansion slider.
  - 1.3.6 added a MediaPipe multi-class selfie segmentation model, an option to keep the filter enabled while its scene is inactive, and removed the AVX2 requirement.
  - 1.3.7 switched to runtime-optimised `.ort` models.

  — [GitHub releases](https://github.com/royshil/obs-backgroundremoval/releases) (the page showed no years; years are inferred from the 1.3.1 "November 2025" label)

### Inferences
- **The first thing to check on the stream PC: the right OBS 33 build of each FiniteSingularity plugin.** If any was installed from the OBS30–32/"Legacy" package before upgrading to 33.0.1, OBS's plugin manager or log will show it as failing or Legacy. Reinstall the OBS33 build of Composite Blur, Advanced Masks, Stroke Glow Shadow, Retro Effects and Noise. Note that Retro Effects calls its OBS 30–32 build "Legacy", which is easy to confuse with OBS's own "Legacy plugin" label.
- Gradient Source, Recursion Effect and Pixel Art are probably shown as Legacy in OBS 33 and are at risk when OBS 34 arrives (mid-2027, per a secondary source). Don't build anything essential on them.
  - Gradient Source can be replaced by a Shaderfilter `gradient` shader, Noise's source, or CSS gradients in the browser overlays.
  - Pixel Art can be replaced by Composite Blur's Pixelate or Retro Effects' Dither/Posterize.
- Background Removal: stay on **1.4.1** unless a later stable release appears. The 1.5.0 pre-release targets OBS 32+, so it fits OBS 33, but it is not marked stable.
- CEF 150 in OBS 33 is a big jump. The app's own overlays are written for Chromium 103 as a floor, so they should be fine, but this is a reason to re-screenshot the overlays after the upgrade.

### Gaps
- No primary OBS release notes were fetched for 33.0's plugin manager or Legacy policy; the "Legacy until 34.0" claim comes from a secondary site.
- I could not find whether Gradient Source 0.3.2, Recursion Effect 0.1.0 or Pixel Art 0.0.4 actually load on OBS 33.0.1. Check the OBS log (Help → Log Files) for "failed to load" lines.
- I did not fetch the exact release date or OBS-33 status of Background Removal 1.4.1 on Windows, or whether a Windows GPU (DirectML/TensorRT) build is in 1.4.1.

---

## Shaderfilter in depth: bundled shaders, writing and porting, parameters, source or transition use, animation with Move, performance

### Takeaway
Shaderfilter is the Swiss-army knife. Any HLSL pixel shader becomes a filter, with parameters defined by annotated uniforms, plus time, audio and random built-ins. For a Melee stream the most useful bundled shaders are `rounded_rect`/`rounded_stroke`, `rectangular_drop_shadow` (cheap), `border`, `zoom_blur`, `glitch_analog`/`VHS`/`VCR`/`scan_line`, `rgb_split`/`Chroma+UV-Distortion`, `vignetting`, `shine` and `spotlight`. Avoid `drop_shadow` at large blur sizes (O(N²)) and `rainbow` (expensive).

### Cited Findings
- **Usage:**
  - Type the shader into the filter's text box or tick "Load shader text from file", then press "Reload effect".
  - OBS uses its own HLSL dialect.
  - An extra-pixels option renders beyond the source's bounds, which is needed for shadows and glows.
  - **A syntax error shows no OBS error: the source just renders nothing. Check Help → Log Files.**

  — [GitHub README](https://github.com/exeldro/obs-shaderfilter)
- **`.shader` vs `.effect`:** a `.shader` file holds only a pixel shader. An `.effect` file includes a vertex shader and needs "Use Effect File (.effect)". To override the whole effect, write an `.effect` that defines the standard uniforms. — [README](https://github.com/exeldro/obs-shaderfilter)
- **Parameters:**
  - Uniforms of type `int`, `float`, `bool`, `string`, `texture2d` and `float4` become UI fields. A `float4` is shown as a colour picker, and underscores in names display as spaces.
  - Defaults are plain assignments; a `float4` default uses braces, e.g. `{0.75,0.75,0.75,1.0}`.
  - Annotations (v2.0+): `label`, `widget_type` (`slider`/`select`/`info`), `minimum`, `maximum`, `step`, and `group` (v2.1+).
  - For selects, use `option_N_value`/`option_N_label`.
  - 2.6.1 added tooltip annotations.

  — [README](https://github.com/exeldro/obs-shaderfilter); [updates](https://obsproject.com/forum/resources/obs-shaderfilter.1736/updates)
- **Built-in uniforms:**
  - Matrix and textures: `ViewProj`, `image`, and the previous-frame textures `prevous_image`/`prevous_output` (2.5.0, spelled so on the page).
  - Time: `elapsed_time`, `elapsed_time_start/_show/_active/_enable`, `local_time`, `loops`, `loop_second`.
  - Wall clock: `current_time_ms/_sec/_min/_hour/...`
  - Random: `rand_f` (per frame), `rand_activation_f`, `rand_instance_f`.
  - Geometry: `uv_offset`, `uv_scale`, `uv_size`, `uv_pixel_interval`.
  - Audio: `audio_peak`, `audio_magnitude` (0–1).

  — [README](https://github.com/exeldro/obs-shaderfilter)
- **Preprocessor:**
  - `#include "file"`
  - `#define NAME value` (no trailing semicolon)
  - `#define USE_PM_ALPHA 1` turns off the built-in premultiplied-alpha correction

  — [README](https://github.com/exeldro/obs-shaderfilter)
- **Porting from Shadertoy:** there is a "shader convert button" (2.3.0), "improved shader conversion" in 2.3.1–2.4.0, and "improved mod conversion" in 2.6.1. Bundled `fire.shader` and `matrix.effect` were converted from Shadertoy. — [updates](https://obsproject.com/forum/resources/obs-shaderfilter.1736/updates); [README](https://github.com/exeldro/obs-shaderfilter)
- **Bundled examples by category** (from README):
  - Distortion and glitch: `Chroma+UV-Distortion`, `glitch_analog`, `VHS`, `VCR`, `scan_line`, `shake.effect`, `twist`, `Swirl`, `ZigZag`, `page-peel`, `zoom_blur`
  - Colour: `selective_color`, `thermal`, `cartoon.effect`, `cell_shaded`, `rgb_split`, `rgb_color_wheel`, `intensity-scope`
  - Shadows, borders and shapes: `drop_shadow`, `rectangular_drop_shadow`, `border`, `rounded_rect`, `rounded_stroke`, `hexagon`, `pie-chart`
  - Glow and light: `bloom`, `glow`, `shine`, `spotlight`, `vignetting`, `luminance`
  - Blur and cleanup: `box-blur`, `gaussian-simple`, `smart_denoise`, `RGSSAA`, `remove_partial_pixels`, `edge_detection`, `background_removal.effect`
  - Animated and backgrounds: `blink`, `hard_blink`, `fire`, `matrix.effect`, `night_sky`, `rainbow`, `gradient`, `perlin_noise.effect`, `rain-window`, `burn`, `dynamic-mask`
  - Multi-copy: `repeat.effect`, `repeat_texture.effect`, `multiply`, `animated_texture.effect`
  - Audio: `audio.shader`
  - Templates: `filter_template.shader` and `filter_template.effect`

  — [README](https://github.com/exeldro/obs-shaderfilter)
- Newer examples:
  - 2.4.0: `3d_swap_transition`, `diffuse_transition`, clock (analog, LED, Nixie), `curve`, `density_sat_hue`, `specular-shine`, `tetra`
  - 2.4.3: `cube_rotating`, `perspective`, `smart_denoise`, `RGSSAA`
  - 2.6.0: 3D panel, zoom blur transition, displacement map, normal map, noise, quadrilateral crop, audio
  - 2.6.1: periodic glitch

  — [updates](https://obsproject.com/forum/resources/obs-shaderfilter.1736/updates)
- **Performance:**
  - `drop_shadow` blur is "O(N²) on the size of the blur, so be very conscious of your GPU usage with a large blur size".
  - `rectangular_drop_shadow`'s cost "does not increase with its size", but it **only works for opaque rectangular sources**.
  - `rainbow` is "an expensive process" with limiters.
  - `pulse.effect` moves vertices, so later filters may clip pixels outside the source.

  — [README](https://github.com/exeldro/obs-shaderfilter); [forum overview](https://obsproject.com/forum/resources/obs-shaderfilter.1736/)
- **Move integration:** 2.5.0 added "move filter transition support". — [updates](https://obsproject.com/forum/resources/obs-shaderfilter.1736/updates)

### Inferences
- **Source and transition use.** The README fetched describes only the filter. But the bundled `*_transition` shaders (3d_swap, diffuse, zoom_blur_transition) and the OpenGL fix to `zoom_blur_transition.shader` mean Shaderfilter must also offer a shader transition. My memory of the repo is that 2.x adds a "User-defined shader" source and transition, but this was not confirmed by a fetched page; verify in OBS's Add Source and Transition menus.
- **Esports uses:**
  - **Webcam frame:** `rounded_rect`, then `rectangular_drop_shadow`. The webcam is opaque and rectangular, so the cheap shadow is valid. Alternatively, use the Advanced Masks rounded rectangle plus Stroke Glow Shadow (below), which has a nicer UI.
  - **Replay/highlight look:** `VHS`/`VCR`/`scan_line`/`glitch_analog` on the highlights clip, or the periodic glitch shader. The Retro Effects VHS/NTSC/CRT filters are more configurable.
  - **Scene-change sting:** zoom_blur transition or `zoom_blur` on the game feed, animated with Move.
  - **Hype moment:** `shake.effect` + `rgb_split` on the game feed, toggled by hotkey. The app's combo clipper already detects combos; obs-websocket `SetSourceFilterEnabled` could fire it, though that is a design idea, not a sourced fact.
  - **`audio.shader` / `audio_peak`:** a crowd-reactive glow on a logo.
- **Animating parameters.** Move's "Move Value"-style filters, linked from the Advanced Masks README, can tween any numeric filter setting, including Shaderfilter uniforms. Combined with `elapsed_time_show`/`_enable`, a shader can restart its animation every time the source appears.
- **Debugging.** Shader errors are silent, so keep the shader files in the repo (e.g. `obs-scripts/shaders/`) and test them on a non-live scene.

### Gaps
- I could not confirm from a fetched page the exact name and location of the shader source or transition, or the Move filter's "Move Value" UI specifics. The Move forum page fetched did not mention Move Value; the Advanced Masks README does.
- There are no measured GPU costs for individual shaders beyond the README's qualitative notes.

---

## Composite Blur in depth: algorithms, effects, masks, background compositing and frosted glass

### Takeaway
Composite Blur gives four algorithms (Gaussian, Box, Dual Kawase, Pixelate, plus Temporal since 1.5.0) and five effect types (Area, Directional, Motion, Zoom, Tilt-Shift). Its masks are Crop, Rectangle, Circle, Source and Image. Its "Background Source for compositing" feature is what makes clean frosted-glass panels possible. **Dual Kawase is the cheap choice for big blurs.** Gaussian at large radii is the expensive one.

### Cited Findings
- **Algorithms:**
  - **Gaussian:** high quality, fractional radii for smooth animation, "computationally heavy at large radii". Works with Area, Directional, Zoom and Motion.
  - **Box:** cheaper, with 1–5 passes; 2 passes come close to Gaussian. Works with Area, Directional, Zoom and Tilt-Shift.
  - **Dual Kawase:** efficient at large radii, Area only.
  - **Pixelate:** Square, Hexagon, Triangle or Circle blocks, Area only.
  - Since 1.5.0: Voronoi, Rhomboid and Triakis pixelate shapes, Gaussian "Vector", a Temporal motion-based blend, and fractional Kawase.

  — [GitHub README](https://github.com/FiniteSingularity/obs-composite-blur); [updates](https://obsproject.com/forum/resources/composite-blur.1780/updates)
- **Effects:**
  - **Area:** even blur in all directions.
  - **Directional:** along one axis, both ways, with an angle.
  - **Motion:** positive direction only, like camera motion blur.
  - **Zoom:** blur grows with distance from a centre point.
  - **Tilt-Shift:** an in-focus plane, with angle, location and thickness.

  — [README](https://github.com/FiniteSingularity/obs-composite-blur)
- **Masks** (all invertible):
  - **Crop:** percent insets **with optional corner radius**.
  - **Rectangle:** centre, width and height; easier to animate.
  - **Circle.**
  - **Source:** another source or scene by alpha, greyscale, luminosity or a custom channel mix, with a multiplier.
  - **Image.**

  — [README](https://github.com/FiniteSingularity/obs-composite-blur)
- **Background Source for compositing:** a second source given so the blur blends with the correct background colour, which avoids dark halos around masked, blurred sources. **Both sources must have the same aspect ratio and cover the canvas 1:1.** — [README](https://github.com/FiniteSingularity/obs-composite-blur)
- 1.1.0 changed the guidance: if background compositing used the `SRGB Off` blending method and shows a light halo, switch the source's Blending Method back to `Default`. — [README](https://github.com/FiniteSingularity/obs-composite-blur); [forum](https://obsproject.com/forum/resources/composite-blur.1780)
- 1.1.0 also added hotkeys to enable or disable blur filters, plus pixelation origin, rotation and colour smoothing. — [updates](https://obsproject.com/forum/resources/composite-blur.1780/updates)
- **A browser source's CSS `backdrop-filter` only blurs content inside that same browser source**, not other OBS sources like a game or camera capture. So frosted glass over the game feed must be done in OBS, not CSS. — [forum thread: frosted glass behind browser source](https://obsproject.com/forum/threads/ios-like-frosted-glass-background-behind-transparent-browser-source.95814); [Blur/aero effects in OBS browser](https://obsproject.com/forum/threads/blur-aero-effects-in-the-browser-of-obs.167493/)
- Fractional radii allow smooth animation with Move. — [README](https://github.com/FiniteSingularity/obs-composite-blur)

### Inferences
- **Frosted-glass panel recipe for this stream.** The panel shapes come from the browser overlays, e.g. the stats popup, side panel cards or bracket.
  1. Put a **duplicate of the game feed** under the browser source, using a Source Clone or a nested scene of the feed.
  2. On it, add Composite Blur: Dual Kawase, Area, radius around 20–40.
  3. For the mask, use a **Source mask set to the overlay's alpha**. This makes the blur follow exactly where the panels are drawn, including CSS-animated panels. A static panel can use a **Rectangle or Crop mask with corner radius**.
  4. Set the **Background Source** to the unblurred game feed so the edges don't get dark halos.

  This replaces the CSS `backdrop-filter` that can't see the game.

  Caveat: a Source mask driven by the whole overlay would also frost behind text and logos. A dedicated "panel shapes only" browser page, e.g. a `?mask=1` variant of a page that draws solid panel rectangles, would give a cleaner mask. That would be a new feature in the overlay app.
- **Other uses:**
  - **Break or BRB scene:** a big Gaussian or Kawase blur of the last game frame or the camera, behind the bracket.
  - **Replay or highlights look:** Motion blur, or Tilt-Shift on the clip.
  - **Scene transitions:** animate the radius from 0 to 40 with Move.
  - **Privacy:** Pixelate over a Dolphin window showing something it shouldn't, toggled by hotkey (1.1.0).
- **Cost:** each blurred copy of a 1080p source is an extra full-frame render plus blur passes. On a single PC also running Dolphin, prefer Dual Kawase or 2-pass Box, keep at most one or two always-on blurs, and disable blur filters in scenes where they're hidden.

### Gaps
- There is no official frosted-glass tutorial; the recipe above is assembled from the README's features.
- There are no published GPU timings per algorithm.

---

## Advanced Masks in depth: shape and source masks, feathering, animation with Move

### Takeaway
Advanced Masks is the right tool for **rounded-corner webcams and shaped reveals**:
- Rectangle masks with per-corner radii, circle, ellipse, polygon, star, heart, squircle, superellipse and superformula shapes, plus source, image, gradient, SVG and FontAwesome masks.
- Chroma Key masks (Advanced and Super) and a **Feather** mask, all since 1.5.0.
- Shapes animatable with Move.
- Scene View Transformation, which lets the mask stay put while the source scales.

### Cited Findings
- **Two families:** Alpha masking (what's visible) and Adjustment masking (targeted hue, saturation, brightness and contrast changes). — [GitHub README](https://github.com/FiniteSingularity/obs-advanced-masks)
- **Shapes:**
  - Rectangle: width, height, rotation, and **independently settable corner radii**.
  - Circle.
  - Ellipse.
  - Regular polygon: sides, radius, corner rounding, rotation.
  - Star: spikes, inner and outer radius, rounding.
  - Heart.

  — [README](https://github.com/FiniteSingularity/obs-advanced-masks)
- **1.5.0 (Jun 11, 2025)** added:
  - an invert option for all shapes
  - squircle, superellipse and Superformula shapes
  - **Chroma Key masks** (Advanced, and Super, an experimental Ultimatte-based algorithm)
  - a **Feather mask** that softens an existing mask's edges, e.g. a chroma key
  - **SVG masks**, from a file or pasted text
  - FontAwesome masks, which need a FontAwesome account

  1.1.0 added scalable and movable source and image masks and a BoomSoMuch-style Alpha/Adjustment Fade mask. — [updates](https://obsproject.com/forum/resources/advanced-masks.1856/updates)
- **Source and image masks** use channels: alpha, luminance, greyscale or custom. **Gradient masks** make fades by size and orientation. — [README](https://github.com/FiniteSingularity/obs-advanced-masks)
- **Scene View Transformation** adjusts a masked source's position and scale while keeping the mask's size and aspect ratio. **Gotcha:** don't also use OBS's own transform on that source, which "may lead to unexpected behavior". — [README](https://github.com/FiniteSingularity/obs-advanced-masks)
- **Shape masks can be animated with Exeldro's Move Value filter.** — [README](https://github.com/FiniteSingularity/obs-advanced-masks)
- 1.5.2 added Move transition support for the rectangle mask. — [updates](https://obsproject.com/forum/resources/advanced-masks.1856/updates)

### Inferences
- **Webcam beside the side panel.** Use Advanced Masks (Alpha, Rectangle, corner radius around 16–24 px to match the overlay pack's card radius), then Stroke Glow Shadow (Stroke in the theme colour, plus an outer Shadow). This keeps the camera's frame in OBS rather than as a CSS frame drawn over the camera. The benefit is that the mask actually crops the camera, with no square camera corners poking past a CSS rounded frame.
  - Trade-off: the corner radius and colours then live in OBS, not in the theme pack. A theme switch via Setup → Theme won't recolour them.
  - Mitigation: keep the frame in CSS and only use the mask to round the camera's corners.
- **Casters cam.** A Background Removal or chroma key mask, then Advanced Masks **Feather** to soften the cut-out edge, then Stroke Glow Shadow as an outer glow in the theme colour. This gives an "esports cut-out" look over the casters panel.
- **Animated reveals.** Use Move to tween the rectangle mask's width or height, e.g. a webcam wipe in on scene change. A star or polygon mask works as a stinger iris on a break scene.
- **Adjustment masks.** These can brighten a dim player cam only in a region, e.g. a face area, without touching the rest.

### Gaps
- I did not find documented feather units or the exact Move Value workflow (property names to target); test these in OBS.
- The CPU/GPU cost of Super Chroma Key, which is experimental, is unknown.

---

## Stroke Glow Shadow, Retro Effects, Noise, 3D Effect, Time Warp Scan, Recursion, Gradient Source, Pixel Art: what they add and how to use them

### Takeaway
Stroke Glow Shadow is the clean, maintained SDF-style outline, glow and shadow for any alpha-masked source, and is StreamFX SDF Effects' replacement. Retro Effects is the most complete free CRT, VHS, NTSC and glitch kit, which suits a Melee (GameCube-era) aesthetic. Noise, 3D Effect and Time Warp Scan are niche "moment" effects. Recursion, Gradient Source and Pixel Art are unmaintained and replaceable.

### Cited Findings
- **Stroke Glow Shadow:**
  - Each effect exists as both a **filter** (drawn with the source) and a **source** (draws only the effect and can take its own filters).
  - Inner and outer placement.
  - Fills: Color (RGBA), Source, or Image (per the forum, 1.5.2 fixed image sources).
  - Stroke: size, offset, Offset Quality (Fast, or More Accurate, which takes 2 passes and doubles samples), anti-alias.
  - Glow and Shadow blur types: Triangular (accurate) or **Dual Kawase ("significantly more efficient")**.
  - Shadow: light angle and distance.
  - "Ignore Source Border" suppresses the effect where content meets the source edge, e.g. a facecam flush with the canvas bottom.

  — [GitHub README](https://github.com/FiniteSingularity/obs-stroke-glow-shadow); [updates](https://obsproject.com/forum/resources/stroke-glow-shadow.1800/updates)
- **Retro Effects filters:**
  - **Chromatic Aberration:** manual, or lens mode.
  - **Frame Skip.**
  - **Interlace.**
  - **Posterize:** with gradient or source palettes.
  - **Dither:** ordered and unordered.
  - **CRT:** 24 phosphor mask layouts, bloom, corner radius, barrel distortion, vignette, black and white levels.
  - **NTSC:** tuning, luma noise and banding, chroma bleed.
  - **Cathode Boot:** an *animatable progress slider*, i.e. a CRT power-on or off.
  - **Matrix Rain.**
  - **Retro Codec:** pixel scale, colours, quality, keyframe interval.
  - **VHS:** jitter, tape wrinkle, pop lines, head-switching noise.
  - **Bloom.**
  - **Scanlines:** sine, square, sawtooth, smoothstep and triangle profiles, period, speed.
  - **Digital Glitch:** blocks, colour drift.
  - **Analog Glitch.**

  — [forum resource](https://obsproject.com/forum/resources/retro-effects.1972/)
- **Noise:** a Noise Source (5 fractal noise types, presets) and a noise displacement filter. — [forum resource](https://obsproject.com/forum/resources/noise.1916)
- **3D Effect:** a 3D effect filter for sources. 0.1.5 adds shear; 0.1.4 adds Move transition support. Known issues are listed in the first section. — [forum resource](https://obsproject.com/forum/resources/3d-effect.1692/)
- **Recursion Effect:** needs transparent areas in the source. — [forum resource](https://obsproject.com/forum/resources/recursion-effect.1008)
- **Time Warp Scan:** a scan line that freezes the image as it passes, with speed, colour, line thickness and rotation options. — [forum resource](https://obsproject.com/forum/resources/time-warp-scan.1167)
- **Pixel Art:** downscale with dithering and colour count. — [forum resource](https://obsproject.com/forum/resources/pixel-art.1789/)

### Inferences
- **Break scene "CRT TV" look.** Put the break playlist (auto_replays.py's clips) or the bracket overlay through Retro Effects **CRT**, then **Scanlines**, then a light **NTSC** chroma bleed. Use **Cathode Boot**, animated with Move, as the scene-in/out (power-on and power-off).
  - Apply these to a nested scene, not to each source.
  - CRT on a browser source makes text fuzzy, so keep it off the live bracket if legibility matters. Use it on the clips frame only.
- **Highlights/replay look.**
  - On the clip: VHS or Analog Glitch at low intensity, plus Chromatic Aberration in lens mode.
  - On the clip's frame: a REPLAY tint via Shaderfilter `selective_color` or Composite Blur Motion at the edges.
  - The app's `/o/highlights` frame is decoration only, so these filters belong on the VLC/media source in OBS.
- **Stroke Glow Shadow on browser sources.** It can outline the cut-out casters cam or the character render art. For browser overlays, prefer doing outlines in CSS. A per-frame SDF on a full-screen browser source costs a full-canvas pass for something CSS does for free.
- **3D Effect.** For a "camera swings to the side" stats-popup moment or a 3D tilted bracket on the break scene. Animate rotation with Move.
- **Time Warp Scan.** A fun crowd- or caster-cam segment between sets; not for always-on use.
- **Noise.** A Noise Source behind a logo for an animated break background, or displacement on a transition. It is cheap to replace with a CSS or canvas animation inside the browser pages if the plugin is unwanted.

### Gaps
- There is no measured GPU cost for any of these; the cost guidance below is inference.

---

## StreamFX: what happened, last working OBS version, and a feature-by-feature replacement map

### Takeaway
StreamFX is **not abandoned but paid-only (Patreon)**. The free GitHub version has had no stable release since 0.11.1 (Feb 2022), and the free 0.12 beta / FreeFX fork reportedly doesn't work on OBS 30.2+. A paid build "for OBS Studio 31.0.1" exists (Mar 2025). Nothing confirms a build for OBS 32 or 33, so on OBS 33.0.1 treat StreamFX as unavailable and use the free plugins the user already has.

### Cited Findings
- The project wiki says "StreamFX has moved to a paid-only release". Releases and source go to Patreon supporters, with tiers by feature set. Cancel any time and keep downloaded binaries. 32-bit is no longer supported. The wiki was last edited 2026-11-16. — [StreamFX wiki: About](https://github.com/Vhonowslend/StreamFX-Public/wiki/About-StreamFX)
- Feature status as the wiki lists it (colour legend not defined on the page):
  - **Green:** 3D Transform, Color Grading, Dynamic Mask, Spout, Sink source, and the encoders (AMF, ProRes, DNxHR, CineForm, NVENC via FFmpeg)
  - **Orange:** Blur
  - **Red:** Auto-Framing, Denoising, Shaders (filter, source and transition), Upscaling, Virtual Greenscreen
  - **⚠️:** SDF Effects
  - **❌:** Displacement Mapping, Source Mirror

  — [StreamFX wiki](https://github.com/Vhonowslend/StreamFX-Public/wiki/About-StreamFX)
- The free GitHub version reportedly hasn't had a stable release since **0.11.1 (Feb 2022)**. A Dec 2024 developer note reportedly says there are no plans to update it. — third-party via search summary ([yostream](https://yostream.io/tutorials/download-install-streamfx-plugin-obs/)); treat with caution
- A Patreon post: "**StreamFX v1.0.0b689 (for OBS Studio 31.0.1)**", Mar 6, 2025. — [Patreon](https://www.patreon.com/posts/123775830) (title via search; not fetched)
- **FreeFX** is a community fork that only repackages 0.12.0b299 binaries, with a minimum of OBS 29. A review says it "doesn't seem to work in OBS 30.2.2" and that it "seems to have been abandoned". — [FreeFX resource](https://obsproject.com/forum/resources/freefx-streamfx-fork.1754/); [reviews](https://obsproject.com/forum/resources/freefx-streamfx-fork.1754/reviews?rating=2)
- Several forum threads blame StreamFX for OBS crashes (anecdotal). — [thread](https://obsproject.com/forum/threads/obs-crashing-on-startup-after-installing-streamfx.165182/)
- Third-party roundups consistently name Composite Blur (blur), Shaderfilter, Stroke Glow Shadow and Move as the replacements. — via search summary ([host-stage](https://www.host-stage.net/case-study/obs-plugin-list-streamers/), [obs-versions](https://obs-versions.com/blog/obs-plugins-install-guide)); low-quality SEO sources
- OBS has NVIDIA filters of its own (Background Removal, plus Blur/Background Blur entries) once NVIDIA's Video Effects redistributable is installed. It needs an RTX 2060 or higher. Users report frame drops and the filter disappearing after SDK updates. — [Streamlabs guide](https://streamlabs.com/content-hub/post/how-to-use-nvidia-background-remover); [forum: frame drops](https://obsproject.com/forum/threads/obs-drops-frames-only-when-using-nvidia-broadcast-background-removal-%E2%80%93-high-end-rig.185862); [forum: blur filter drops](https://obsproject.com/forum/threads/immediate-frame-drops-when-using-the-nvidia-background-blur-sdk-filter.183035/post-673844)
- Exeldro's **Source Clone** (0.2.3, Mar 2026) clones sources so they can have different filters from the original. — [Exeldro author page](https://obsproject.com/forum/resources/authors/exeldro.128836/)
- Move 3.2.2 includes an **NVIDIA AR Move filter** that uses face landmarks and needs NVIDIA AR installed. — [Move resource](https://obsproject.com/forum/resources/move.913/)

### Replacement map (StreamFX feature → free replacement)
- **3D Transform** → Exeldro **3D Effect** (0.1.5, with shear and Move support), or Shaderfilter `perspective`/`3D panel`/`cube_rotating`. Animate with **Move**. — [3D Effect](https://obsproject.com/forum/resources/3d-effect.1692/); [shaderfilter updates](https://obsproject.com/forum/resources/obs-shaderfilter.1736/updates)
- **Blur** (box, gaussian, dual filter, zoom, directional, with masks) → **Composite Blur**, a superset: adds tilt-shift, motion, pixelate shapes, temporal, and source/image masks. — [Composite Blur](https://github.com/FiniteSingularity/obs-composite-blur)
- **Shaders** (filter, source and transition) → **obs-shaderfilter**. — [shaderfilter](https://github.com/exeldro/obs-shaderfilter)
- **SDF Effects** (outline, glow, shadow) → **Stroke Glow Shadow**. — [SGS](https://github.com/FiniteSingularity/obs-stroke-glow-shadow)
- **Dynamic Mask** (channel masks from another source) → **Advanced Masks** source/image masks with custom channel mixes. — [Advanced Masks](https://github.com/FiniteSingularity/obs-advanced-masks)
- **Source Mirror** → Exeldro **Source Clone**. — [author page](https://obsproject.com/forum/resources/authors/exeldro.128836/)
- **Displacement Mapping** → Shaderfilter's displacement map example (2.6.0), or the Noise displacement filter. — [shaderfilter updates](https://obsproject.com/forum/resources/obs-shaderfilter.1736/updates); [Noise](https://obsproject.com/forum/resources/noise.1916)
- **NVIDIA Virtual Greenscreen** → OBS's NVIDIA Background Removal filter (RTX), or royshil **Background Removal** (any GPU or CPU). — [Streamlabs guide](https://streamlabs.com/content-hub/post/how-to-use-nvidia-background-remover); [royshil releases](https://github.com/royshil/obs-backgroundremoval/releases)
- **NVIDIA Auto-Framing / Face Tracking** → Move's NVIDIA AR Move filter. — [Move](https://obsproject.com/forum/resources/move.913/)
- **NVIDIA Denoising** → Shaderfilter `smart_denoise` (a spatial shader, not AI). — [shaderfilter updates](https://obsproject.com/forum/resources/obs-shaderfilter.1736/updates)
- **NVIDIA Upscaling** → no free OBS-plugin equivalent found (see Gaps).

### Inferences
- **Color Grading** (lift, gamma, gain, curves) → OBS's built-in **Apply LUT** and Color Correction filters cover most of it, plus Shaderfilter `curve`/`density_sat_hue`. The built-in LUT filter is from my knowledge of OBS, not a fetched source.
- **Spout** → there are standalone Spout2 plugins; the 3D Effect forum mentions Spout2 sources in use. Not researched.
- **Encoders** → OBS core encoders, which StreamFX's FFmpeg wrappers duplicated.
- There's nothing to gain from chasing StreamFX on OBS 33. If an old scene collection references StreamFX filters, those filters will be missing; rebuild them with the plugins above.

### Gaps
- No primary source gives the last OBS version the **free** StreamFX build works on; reports point to ≤ OBS 29/30.0.
- No source confirms whether a paid StreamFX build exists for OBS 32/33. The StreamFX forum updates page returned 404.
- No free AI upscaling plugin was identified.

---

## Performance on a single PC also running Slippi Dolphin and browser sources

### Takeaway
The plugins' own docs flag the expensive paths:
- Shaderfilter `drop_shadow` at large blur (O(N²)) and `rainbow`
- Composite Blur Gaussian at large radius
- Stroke Glow Shadow's Triangular blur and "More Accurate" stroke (2 passes)
- AI background removal (NVIDIA or royshil), which forum users link to frame drops

The cheap choices are Dual Kawase everywhere, `rectangular_drop_shadow` for rectangles, and Fast stroke offset.

### Cited Findings
- `drop_shadow` cost is O(N²) in blur size; `rectangular_drop_shadow` cost doesn't grow with size (opaque rectangles only); `rainbow` is expensive. — [shaderfilter README](https://github.com/exeldro/obs-shaderfilter)
- Gaussian is "computationally heavy at large radii". Box is cheaper and Dual Kawase is efficient at large radii. A passthrough when no blur is applied was added in 1.0.3. — [Composite Blur README](https://github.com/FiniteSingularity/obs-composite-blur); [updates](https://obsproject.com/forum/resources/composite-blur.1780/updates)
- In Stroke Glow Shadow, Dual Kawase blur is "significantly more efficient" than Triangular. "More Accurate" offset is two passes and doubles texture samples. — [SGS README](https://github.com/FiniteSingularity/obs-stroke-glow-shadow)
- NVIDIA background removal and blur in OBS: users report "frame drops only when using" them on high-end rigs. — [forum](https://obsproject.com/forum/threads/obs-drops-frames-only-when-using-nvidia-broadcast-background-removal-%E2%80%93-high-end-rig.185862); [forum](https://obsproject.com/forum/threads/immediate-frame-drops-when-using-the-nvidia-background-blur-sdk-filter.183035/post-673844)
- royshil Background Removal 1.3.6 added an option to *keep the filter enabled when a scene is inactive*. The default is presumably off, which saves inference while hidden. Windows GPU builds (`-gpu`) and TensorRT returned in 1.3.3. — [releases](https://github.com/royshil/obs-backgroundremoval/releases)
- The app's own OBS-health module already flags render lag, encoder lag and low fps (CLAUDE.md, OBS health section). Its lights are the live check for any of this.

### Inferences
- **The biggest real costs are:**
  1. AI background removal on the casters cam
  2. full-canvas blurs (frosted glass) that re-render a 1080p game feed
  3. effects on large browser sources, since each filter on a browser source forces an extra render-to-texture of a full-canvas page
- **Mitigations:**
  - Run Background Removal on the GPU build at a reduced resolution or interval. In royshil's plugin, set the segmentation interval/threshold and use a smaller model. On an RTX card, prefer OBS's NVIDIA filter (Tensor cores), but test for frame drops.
  - Put effects on a nested scene that only exists where it's shown, and **disable filters in scenes where they aren't visible**. Hidden sources still render if they're in the active scene.
  - Prefer Dual Kawase or Box over Gaussian.
  - Prefer `rectangular_drop_shadow` over `drop_shadow`.
  - Prefer CSS for outlines and shadows on browser overlays. Chromium does them inside the page, which is already one texture.
  - Don't stack Retro Effects CRT + bloom + NTSC on the live game feed. Melee viewers care about crisp 60 fps, and every filter adds GPU work on the same GPU Dolphin is using.
- **Dolphin and the GPU.** Dolphin's GPU load competes with OBS's compositor. If OBS shows "skipped frames due to rendering lag", reduce effects first, then consider OBS running as admin, which gives it GPU priority on Windows; that last one is from general OBS practice, not a fetched source.
- **Never-run list for the always-on game scene:**
  - Gaussian blur at radius over 30
  - `drop_shadow` at large size
  - `rainbow`
  - Super Chroma Key (experimental)
  - Temporal blur
  - Recursion Effect
  - two different AI background-removal filters

### Gaps
- No benchmark numbers (ms per frame) were found for any plugin. Measure with OBS's Stats dock (render time) on the stream PC with Dolphin running.

---

## Other visual plugins worth knowing

### Takeaway
**Move (Exeldro)** is the essential companion: it animates every effect above, as transitions, Move Source and value tweens. **Source Clone** replaces StreamFX Source Mirror. **Color Monitor** gives scopes for matching cameras. Other Exeldro tools (Replay Source, Freeze Filter, Downstream Keyer, Source Record) are useful for a tournament stream.

### Cited Findings
- **Move 3.2.2:**
  - Move transition: matches sources by name, configurable easing, curve and zoom.
  - Move Source filter.
  - Triggers: Activate, Deactivate, Show, Hide, Enable, hotkeys, or chaining.
  - Override filter.
  - NVIDIA AR Move.
  - Move Action filter: canvas support in 3.2.0; setting groups and the OBS 33 folder structure in 3.2.2.
  - Minimum OBS 25.

  — [Move resource](https://obsproject.com/forum/resources/move.913/)
- Exeldro's recently updated tools:
  - **Replay Source** 1.8.2 (Nov 2, 2026): instant slow-motion replay from memory.
  - **Source Record** 0.5.0 (Nov 7, 2026): records a single source.
  - **Downstream Keyer** 0.4.5 (Oct 28, 2026).
  - **Draw** 0.3.3.
  - **Source Clone** 0.2.3 (Mar 13, 2026).
  - **Freeze Filter** 0.3.5 (Jul 16, 2025).
  - **Transition Table** 0.3.1.
  - **Dynamic Delay** 0.1.4 (Nov 2022).

  — [Exeldro author page 1](https://obsproject.com/forum/resources/authors/exeldro.128836/), [page 2](https://obsproject.com/forum/resources/authors/exeldro.128836/?page=2)
- **Color Monitor (norihiro) 0.9.5:** vectorscope, waveform, histogram, zebra, false colour and focus peaking sources, plus a dock. Minimum OBS 30. OBS 32/33 not confirmed. One report of "failed to load" on Windows. — [forum resource](https://obsproject.com/forum/resources/color-monitor.1277/); [GitHub](https://www.github.com/norihiro/obs-color-monitor)

### Inferences
- **For this stream:**
  - **Move** to animate mask, blur and shader values on scene changes.
  - **Freeze Filter** to freeze the game feed on GAME!, combined with a Shaderfilter or Composite Blur tween into a game-end card. This pairs with the app's stats popup.
  - **Replay Source** as a native OBS instant replay, an alternative or complement to the replay buffer + `auto_replays.py` pipeline.
  - **Downstream Keyer** to keep the scoreboard over every scene.
  - **Color Monitor** to match the player cam and caster cam white balance before the event.
- **Probably not worthwhile:**
  - **obs-scale-to-sound:** the app's overlays can react to audio themselves, and Shaderfilter now has `audio_peak`.
  - **obs-text-pthread:** text is all browser-rendered here.

  Neither was researched in depth.

### Gaps
- I did not research obs-scale-to-sound, obs-text-pthread or the standalone LUT tools; these mentions are not sourced.
- I could not confirm Move Value's current name or location within Move 3.2.2. The Move page lists Move Source, Move Action and an audio move filter, but the Advanced Masks README links a "Move Value filter".

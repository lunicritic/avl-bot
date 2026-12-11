# Graphics tools

Install the project dependencies with npm ci and run npm run test:gfx for the offline tests.
The bot can render the bundled geometric match card using Node.js, Sharp and the included OFL fonts.
The canonical input lives in src/gfx/templates/classic_matchcard_v1. Replace the team labels, colours and transparent PNGs in a copy to create your own card.

The optional Blender pipeline can assemble scene specifications and render transparent subjects. Install Blender and set BLENDER_BIN if the executable is outside PATH. Install the Python dependencies in gfx/requirements.txt when using image postprocessing. The fixtures under gfx/examples use generated artwork. Paths in the sample JSON files are relative to the file.

Live avatar and match retrieval uses the operator's configured Roblox and league data integrations. To render a bundled example, run npm run gfx:special -- preview --spec gfx/examples/special-team-vs-team.json --output sample.png. Set integration keys in your local environment only and choose avatars and logos you have permission to use.

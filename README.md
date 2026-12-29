# India City Drive • Real Streets v3

A personal, single-player browser game set in Gandhinagar, Kanpur and Sultanpur.

## Start here

Open index.html in a browser or serve it from a static website. The compiled page contains its own code, engine and maps. No account, API key, server code, app installation or package manager is needed to run the file. A private hosting provider may require sign-in to view a hosted copy.

Choose Gandhinagar, Free drive and Easy. You start beside a compact car. For a different vehicle, walk forward along the row. Enter, start the engine and steer gently right as you leave the kerb. Stay left on city roads. Come to a complete stop to get out. On touch devices, landscape orientation provides more space.

| Action | Keyboard | Touch |
|---|---|---|
| Move or drive | W/S or up/down | Walk/Back or Drive/Brake |
| Turn | A/D or left/right | Left/right buttons |
| Run | Hold Shift while walking | Hold Run and Walk |
| Jump or brake quickly | Space | Jump or Brake |
| Enter or exit a stopped vehicle | F | Enter or Exit vehicle |
| Start or stop the engine | K | Engine button |
| Map | M, Escape to return | Mini-map, Close map |
| Pause | P or Escape | Pause |
| Recovery | R | Reset |

Free Drive allows open terrain and saves the current position and changed vehicles in browser storage. Choose the same city and settings and select Continue saved drive. One save per city and settings combination. A new drive can replace that save. Browser data does not sync across devices, profiles or domains. Some browsers restrict storage for local files.

For missions, select one of the 15 numbered stages per city. You begin in the assigned vehicle. Follow the green route. The stages reuse three main objectives with variations in routes, conditions and settings. Stars are stored separately. Custom settings override stage presets.

## Edit and rebuild

- game.js contains the complete game code. Start at setupFree, interact, walk, drive, render3 and topDown.
- page.html contains markup and insertion markers. Open index.html to play.
- style.css controls layout and touch controls.
- maps.json contains the three processed map datasets. Road segments contain x1, z1, x2, z2, simulated width, name index and one-way flag. Local coordinates are metres east and south of each centre. Buildings contain height followed by x,z pairs. Areas contain a water flag followed by x,z pairs. Places contain x, z, name and category.
- three.js and THREE-LICENSE.txt contain the bundled Three.js engine and its MIT licence.
- build.py combines these sources into index.html. From this folder run `python3 build.py` after editing. Python is needed only for rebuilding.
- test.cjs runs with `node test.cjs`. It checks route creation, movement, vehicle switching, safe exits and save restoration, using simulated browser controls and a stub renderer. No npm installation is required.

## Final playtest

1. In each city, start on foot, walk and run, then enter a vehicle and start the engine.
2. Drive away, brake to a complete stop and get out. Walk to another vehicle and check its registration.
3. Cross open land, return to the road and confirm that solid obstacles stop the vehicle.
4. Pause, return to the menu and continue the saved trip with the same city and settings.
5. Select a numbered stage and check navigation, weather, traffic, fines and parking.
6. On a phone, test simultaneous steering and acceleration. Check both views on WebGL-capable hardware.

## Scope and attribution

This build uses stylized geometry, simplified collisions, variable traffic and basic off-road speed limits. Vehicle entry and exit are instant. Detailed interiors, door animations, realistic suspension and audio are not included. The engine falls back to a top-down canvas view if WebGL is unavailable. Terrain and signs are approximate. This is a game, not a navigation service.

Map data © OpenStreetMap contributors. Modified map database distributed under ODbL 1.0.
https://www.openstreetmap.org/copyright
https://opendatacommons.org/licenses/odbl/1-0/

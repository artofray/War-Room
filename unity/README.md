# War Room: Unity (Quest 3S mixed reality)

This is the native Unity version of War Room. The web prototype in the repository root is kept as a reference.

Milestone 1 places a board on your real table, builds a wall of physics blocks and lets you knock it down with a trebuchet. You fire with the right trigger or with an index-finger pinch. When about 90% of the wall is down, it rebuilds after 3 seconds.

## One-time setup (step 1)

You need Unity Hub, the latest **Unity 6 LTS** with **Android Build Support** (including OpenJDK and the Android SDK and NDK), and a Quest 3S in developer mode. Meta's menu names can differ slightly between SDK versions.

1. **Create the project before you switch branches.** While you're on `main`, open Unity Hub, choose New project, and pick the **Universal 3D** template. Name it `WarRoom` and set its location to the `unity` folder of this repo, so the project ends up at `unity/WarRoom`. Unity Hub won't create a project in a folder that already has files in it.
2. **Install the Meta SDK.** In the Asset Store, add the **Meta XR All-in-One SDK** (it includes Core, Interaction and the MR Utility Kit), then import it with Window > Package Manager > My Assets. Accept the restart prompts.
3. **Switch the platform to Android.** In File > Build Profiles, choose Android and select Switch Platform. Then choose Meta Quest if it's offered.
4. **Fix the project settings.** Open Meta > Tools > Project Setup Tool and select **Fix All** for Android. Repeat until nothing is left.
5. **Build the scene.** In a new scene, open Meta > Tools > Building Blocks and add these four:
   - Camera Rig
   - Passthrough
   - Hand Tracking
   - MR Utility Kit
6. **Set the MRUK data source.** On the MRUK object, set Scene Settings > Data Source to **Device With Prefab Fallback**. Your Quest's room scan is used on the device, and a sample room is used in the editor.
7. **Check passthrough on the Quest.** Save the scene as `Assets/WarRoom/WarRoom.unity`, connect the Quest over USB, and choose **Build and Run**. **Verify:** you see your room through the headset.
8. **Commit.** Commit `Assets`, `Packages` and `ProjectSettings`. The `.gitignore` here leaves out `Library`, `Temp` and the build output.

## Add the game (steps 2 and 3)

1. Merge the `unity-milestone-1` branch. Unity imports `Assets/WarRoom/Scripts/WarRoomGame.cs`.
2. In the scene, create an empty GameObject named `WarRoom` and add the **WarRoomGame** component to it.
3. Make sure your Quest has a room scan with a **table**. On the Quest, open Settings > Physical Space > Space Setup, and mark a table when you scan. Without a table, the board appears 1 m in front of where you start, at table height.
4. Build and Run.

**In the editor:** press Play. MRUK loads a sample room. To fire, right-click the WarRoomGame component and choose **Fire**.

## What to check

| Step | Check |
| --- | --- |
| 2 Placement | The board rests on the real table and doesn't float or sink. The log shows `[WarRoom] Table found`. |
| 3 Physics | One or two shots topple blocks, and the wall rebuilds once it's down. Nothing jitters while standing still or falls through the board. |
| 4 Build | The console shows zero compile errors, and the APK runs on the Quest 3S. |

If the blocks jitter or fall through, the settings to tune are at the top of `WarRoomGame.cs`: `blockFraction` (block size), plus the physics values set in `Awake`.

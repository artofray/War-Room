using System.Collections;
using System.Collections.Generic;
using Meta.XR.MRUtilityKit;
using UnityEngine;

// Milestone 1: put a board on the real table, build a wall of physics blocks,
// fire a trebuchet with the right trigger or an index pinch, reset when the wall is down.
// Everything is spawned from code, so the scene only needs this component on an empty GameObject.
public class WarRoomGame : MonoBehaviour
{
    [Header("Board")]
    [Tooltip("Largest board side in meters; the board shrinks to fit smaller tables.")]
    public float maxBoardSize = 0.8f;
    public float minBoardSize = 0.3f;

    [Header("Wall (sizes are fractions of the board size)")]
    public int wallColumns = 10;
    public int wallRows = 3;
    public float blockFraction = 0.04f;

    [Header("Trebuchet")]
    public float flightTime = 1.1f;
    public float projectileMass = 8f;
    public float aimSpread = 0.03f; // fraction of board size

    [Header("Win check")]
    [Range(0f, 1f)] public float knockedDownShare = 0.9f;
    public float resetDelay = 3f;

    Transform board;
    float boardSize;
    float boardTopY;
    Vector3 launchPoint;
    readonly List<Rigidbody> blocks = new List<Rigidbody>();
    readonly List<Vector3> blockHomes = new List<Vector3>();
    OVRHand[] hands = new OVRHand[0];
    readonly Dictionary<OVRHand, bool> wasPinching = new Dictionary<OVRHand, bool>();
    bool resetting;

    void Awake()
    {
        // Small objects need a tighter contact offset and more solver iterations to stack without jitter.
        Physics.defaultContactOffset = 0.001f;
        Physics.defaultSolverIterations = 12;
        Physics.defaultSolverVelocityIterations = 4;
        Time.fixedDeltaTime = 1f / 72f;
    }

    void Start()
    {
        if (MRUK.Instance != null)
            MRUK.Instance.RegisterSceneLoadedCallback(PlaceOnTable);
        else
        {
            Debug.LogWarning("[WarRoom] No MRUK in scene; using fallback placement.");
            PlaceInFrontOfPlayer();
        }
    }

    // ---------- Step 2: placement ----------

    void PlaceOnTable()
    {
        var room = MRUK.Instance.GetCurrentRoom();
        var table = room != null ? room.FindLargestSurface(MRUKAnchor.SceneLabels.TABLE) : null;
        if (table == null)
        {
            Debug.LogWarning("[WarRoom] No table in the room scan; using fallback placement.");
            PlaceInFrontOfPlayer();
            return;
        }

        // Find the top surface by casting down onto the table anchor.
        Vector3 center = table.GetAnchorCenter();
        Vector3 top = center;
        var ray = new Ray(center + Vector3.up * 2f, Vector3.down);
        if (table.Raycast(ray, 4f, out var hit))
            top = hit.point;

        float tableSide = 0.6f;
        if (table.PlaneRect.HasValue)
            tableSide = Mathf.Min(table.PlaneRect.Value.width, table.PlaneRect.Value.height);

        float size = Mathf.Clamp(tableSide * 0.9f, minBoardSize, maxBoardSize);
        Debug.Log($"[WarRoom] Table found. Top {top}, side {tableSide:F2} m, board {size:F2} m.");
        BuildBoard(top, size);
    }

    void PlaceInFrontOfPlayer()
    {
        Transform head = Camera.main != null ? Camera.main.transform : transform;
        Vector3 forward = Vector3.ProjectOnPlane(head.forward, Vector3.up).normalized;
        if (forward.sqrMagnitude < 0.01f) forward = Vector3.forward;
        Vector3 top = head.position + forward * 1f;
        top.y = 0.75f; // typical table height, assuming the rig's floor-level tracking origin
        BuildBoard(top, 0.6f);
    }

    void BuildBoard(Vector3 surfaceTop, float size)
    {
        boardSize = size;

        // Face the board toward the player: near edge is "our" side, far edge is the enemy wall.
        Transform head = Camera.main != null ? Camera.main.transform : transform;
        Vector3 toBoard = Vector3.ProjectOnPlane(surfaceTop - head.position, Vector3.up);
        Quaternion facing = toBoard.sqrMagnitude > 0.0001f ? Quaternion.LookRotation(toBoard.normalized) : Quaternion.identity;

        if (board != null) Destroy(board.gameObject);
        board = new GameObject("Board").transform;
        board.SetPositionAndRotation(surfaceTop, facing);

        // Thin slab that sits just on the real table and gives the blocks something to stand on.
        float thickness = 0.01f;
        var slab = Box("Slab", new Vector3(size, thickness, size), new Color(0.35f, 0.5f, 0.3f));
        slab.transform.SetParent(board, false);
        slab.transform.localPosition = new Vector3(0f, thickness / 2f, 0f);
        boardTopY = surfaceTop.y + thickness;

        BuildTrebuchet();
        BuildWall();
    }

    // ---------- Step 3: wall, trebuchet, firing ----------

    void BuildWall()
    {
        foreach (var b in blocks) if (b != null) Destroy(b.gameObject);
        blocks.Clear();
        blockHomes.Clear();

        float b3 = boardSize * blockFraction;
        float wallZ = boardSize * 0.3f; // toward the far edge
        float startX = -(wallColumns - 1) * b3 / 2f;

        for (int row = 0; row < wallRows; row++)
        {
            // Offset every other row like real masonry, so the wall interlocks.
            float offset = (row % 2 == 1) ? b3 / 2f : 0f;
            for (int col = 0; col < wallColumns; col++)
            {
                if (row % 2 == 1 && col == wallColumns - 1) continue;
                var local = new Vector3(startX + col * b3 + offset, 0f, wallZ);
                Vector3 world = board.TransformPoint(local);
                world.y = boardTopY + b3 / 2f + row * b3 + 0.0005f;

                var go = Box("Block", Vector3.one * b3, new Color(0.62f, 0.6f, 0.55f));
                go.transform.SetPositionAndRotation(world, board.rotation);
                var rb = go.AddComponent<Rigidbody>();
                rb.mass = 1f;
                rb.interpolation = RigidbodyInterpolation.Interpolate;
                blocks.Add(rb);
                blockHomes.Add(world);
            }
        }
        resetting = false;
    }

    void BuildTrebuchet()
    {
        float s = boardSize;
        Vector3 basePos = board.TransformPoint(new Vector3(0f, 0f, -s * 0.35f));
        basePos.y = boardTopY;

        var frame = Box("Trebuchet", new Vector3(s * 0.08f, s * 0.1f, s * 0.08f), new Color(0.45f, 0.3f, 0.15f));
        frame.transform.SetParent(board, true);
        frame.transform.SetPositionAndRotation(basePos + Vector3.up * s * 0.05f, board.rotation);
        Destroy(frame.GetComponent<Collider>()); // decoration only for now

        var arm = Box("Arm", new Vector3(s * 0.015f, s * 0.15f, s * 0.015f), new Color(0.3f, 0.2f, 0.1f));
        arm.transform.SetParent(board, true); // not under the scaled frame, which would shear it
        arm.transform.position = basePos + Vector3.up * s * 0.15f;
        arm.transform.rotation = board.rotation * Quaternion.Euler(-30f, 0f, 0f);
        Destroy(arm.GetComponent<Collider>());

        launchPoint = basePos + Vector3.up * s * 0.22f;
    }

    [ContextMenu("Fire")]
    public void Fire()
    {
        if (board == null || blocks.Count == 0) return;

        float b3 = boardSize * blockFraction;
        Vector3 target = board.TransformPoint(new Vector3(0f, 0f, boardSize * 0.3f));
        target.y = boardTopY + b3 * wallRows * 0.5f;
        target += board.right * Random.Range(-aimSpread, aimSpread) * boardSize;

        // Ballistic velocity that reaches the target in flightTime seconds.
        Vector3 v = (target - launchPoint - 0.5f * Physics.gravity * flightTime * flightTime) / flightTime;

        var ball = GameObject.CreatePrimitive(PrimitiveType.Sphere);
        ball.name = "Stone";
        ball.transform.position = launchPoint;
        ball.transform.localScale = Vector3.one * b3 * 1.2f;
        ball.GetComponent<Renderer>().material.color = new Color(0.25f, 0.25f, 0.25f);
        var rb = ball.AddComponent<Rigidbody>();
        rb.mass = projectileMass;
        rb.collisionDetectionMode = CollisionDetectionMode.ContinuousDynamic;
        rb.interpolation = RigidbodyInterpolation.Interpolate;
        rb.linearVelocity = v;
        Destroy(ball, 6f);
    }

    void Update()
    {
        if (FirePressed()) Fire();
        CleanUpFallen();
        CheckWallDown();
    }

    bool FirePressed()
    {
        bool fire = OVRInput.GetDown(OVRInput.Button.PrimaryIndexTrigger, OVRInput.Controller.RTouch);

        // Hands: fire on the frame an index pinch starts.
        if (hands.Length == 0 || Time.frameCount % 120 == 0)
            hands = FindObjectsByType<OVRHand>(FindObjectsSortMode.None);
        foreach (var hand in hands)
        {
            if (hand == null || !hand.IsTracked) continue;
            bool pinching = hand.GetFingerIsPinching(OVRHand.HandFinger.Index);
            wasPinching.TryGetValue(hand, out bool was);
            if (pinching && !was) fire = true;
            wasPinching[hand] = pinching;
        }
        return fire;
    }

    void CleanUpFallen()
    {
        if (board == null) return;
        // Anything that dropped well below the board fell off the table; stop simulating it.
        for (int i = 0; i < blocks.Count; i++)
        {
            var b = blocks[i];
            if (b != null && b.position.y < boardTopY - 1f) { Destroy(b.gameObject); blocks[i] = null; }
        }
    }

    void CheckWallDown()
    {
        if (resetting || blocks.Count == 0) return;
        float b3 = boardSize * blockFraction;
        int down = 0;
        for (int i = 0; i < blocks.Count; i++)
        {
            var b = blocks[i];
            bool moved = b == null
                || Vector3.Distance(b.position, blockHomes[i]) > b3 * 0.75f
                || Vector3.Angle(b.transform.up, Vector3.up) > 45f;
            if (moved) down++;
        }
        if (down >= Mathf.CeilToInt(blocks.Count * knockedDownShare))
            StartCoroutine(ResetWallSoon());
    }

    IEnumerator ResetWallSoon()
    {
        resetting = true;
        Debug.Log("[WarRoom] Wall down! Rebuilding.");
        yield return new WaitForSeconds(resetDelay);
        BuildWall();
    }

    // ---------- helpers ----------

    static GameObject Box(string name, Vector3 size, Color color)
    {
        var go = GameObject.CreatePrimitive(PrimitiveType.Cube);
        go.name = name;
        go.transform.localScale = size;
        go.GetComponent<Renderer>().material.color = color;
        return go;
    }
}

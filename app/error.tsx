"use client";

export default function BoardError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "#14110e", color: "#fff", padding: 24, fontFamily: "system-ui, sans-serif" }}>
      <div style={{ maxWidth: 420 }}>
        <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>The board hit a problem.</h1>
        <p style={{ color: "#c8c8c8", lineHeight: 1.45 }}>Reload to read the last saved snapshot. Reloading does not wake a bot.</p>
        <button onClick={() => reset()} style={{ marginTop: 16, padding: "10px 14px", borderRadius: 999, border: 0, background: "#fff", color: "#14110e", fontWeight: 700 }}>
          Reload
        </button>
      </div>
    </main>
  );
}

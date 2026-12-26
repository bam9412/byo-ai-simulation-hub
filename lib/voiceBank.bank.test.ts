import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { categoryOf, pickVoiceLine, voicePool, voiceCaptionText, VOICE_CATEGORIES, voiceRow } from "./voiceBank";
import { TALK_SLUGS } from "./talk";
import { readdirSync } from "node:fs";
import catalog from "./voice-catalog.json";
import { notifyBotRespawn, respawnVoiceFromEvent, onBotRespawn, BOT_RESPAWN_EVENT } from "./canyonHub/respawnVoice";

const CATALOG = catalog as Record<string, Record<string, { text: string; en?: string }>>;

describe("Catalog integrity", () => {
  it("has all nine bots with at least 42 entries", () => {
    for (const slug of TALK_SLUGS) {
      const botCatalog = Object.keys(CATALOG[slug]);
      assert.ok(botCatalog.length >= 42, `Bot ${slug} has less than 42 entries`);
    }
  });

  it("every entry has a non-empty string 'text'", () => {
    for (const slug of TALK_SLUGS) {
      const botCatalog = Object.keys(CATALOG[slug]);
      for (const entry of botCatalog) {
        const row = voiceRow(slug, entry);
        assert.ok(row?.text, `Bot ${slug} entry ${entry} has no 'text'`);
      }
    }
  });

  it("voicePool(slug, category) is non-empty for every bot and every category", () => {
    for (const slug of TALK_SLUGS) {
      for (const category of VOICE_CATEGORIES) {
        const pool = voicePool(slug, category);
        assert.ok(pool.length > 0, `Bot ${slug} category ${category} has an empty pool`);
      }
    }
  });

  it("rendered clips, when present, match the catalog (clips are optional; Web Speech is the fallback)", () => {
    if (!existsSync(join(process.cwd(), "public", "voices"))) return;
    for (const slug of TALK_SLUGS) {
      const botCatalog = Object.keys(CATALOG[slug]);
      for (const entry of botCatalog) {
        const audioPath = join(process.cwd(), "public", "voices", slug, entry + ".mp3");
        assert.ok(existsSync(audioPath), `Audio file for ${slug}/${entry} does not exist`);
      }
    }
  });

  it("every file in public/voices/<slug>/ ending in .mp3 has a catalog entry", () => {
    for (const slug of TALK_SLUGS) {
      const voiceDir = join(process.cwd(), "public", "voices", slug);
      const files = existsSync(voiceDir) ? readdirSync(voiceDir) : [];
      for (const file of files) {
        if (file.endsWith(".mp3")) {
          const id = file.slice(0, -4);
          assert.ok(Object.keys(CATALOG[slug]).includes(id), `Catalog entry for ${slug}/${id} does not exist`);
        }
      }
    }
  });
});

describe("Non-repeating random picks", () => {
  it("picks are in the pool and never equal the previous pick", () => {
    for (const slug of TALK_SLUGS) {
      for (const category of VOICE_CATEGORIES) {
        const pool = voicePool(slug, category);
        if (pool.length < 2) continue;
        let last = pickVoiceLine(slug, category);
        for (let i = 0; i < 40; i++) {
          const next = pickVoiceLine(slug, category);
          assert.ok(pool.includes(next), `Pick ${next} is not in the pool`);
          assert.notEqual(next, last, `Pick ${next} is the same as the previous pick ${last}`);
          last = next;
        }
      }
    }
  });

  it("picks with seeded deterministic random function", () => {
    let s = 7;
    const rnd = () => {
      s = (s * 16807) % 2147483647;
      return s / 2147483647;
    };

    for (const slug of TALK_SLUGS) {
      for (const category of VOICE_CATEGORIES) {
        const pool = voicePool(slug, category);
        if (pool.length < 2) continue;
        let last = pickVoiceLine(slug, category, rnd);
        for (let i = 0; i < 40; i++) {
          const next = pickVoiceLine(slug, category, rnd);
          assert.ok(pool.includes(next), `Pick ${next} is not in the pool`);
          assert.notEqual(next, last, `Pick ${next} is the same as the previous pick ${last}`);
          last = next;
        }
      }
    }
  });
});

describe("Nova captions", () => {
  it("every nova catalog entry has non-empty English text", () => {
    for (const [id, row] of Object.entries(CATALOG["nova"])) {
      assert.ok(row.text && row.text.trim(), `Nova entry ${id} has no text`);
      assert.equal(voiceCaptionText("nova", id), row.text);
    }
  });
});

describe("Respawn trigger lookup", () => {
  it("voicePool(slug, 'respawn') contains exactly respawn-1..respawn-4", () => {
    for (const slug of TALK_SLUGS) {
      const respawnPool = voicePool(slug, "respawn");
      assert.deepEqual(respawnPool.sort(), ["respawn-1", "respawn-2", "respawn-3", "respawn-4"]);
    }
  });

  it("categoryOf('respawn-3') === 'respawn'", () => {
    assert.equal(categoryOf("respawn-3"), "respawn");
  });

  it("pickVoiceLine(slug, 'respawn') returns one of respawn-1..respawn-4", () => {
    for (const slug of TALK_SLUGS) {
      const pick = pickVoiceLine(slug, "respawn");
      assert.ok(["respawn-1", "respawn-2", "respawn-3", "respawn-4"].includes(pick), `Pick ${pick} is not a valid respawn clip`);
    }
  });

  it("notifyBotRespawn and respawnVoiceFromEvent work with fake window", () => {
    const target = new EventTarget();
    (globalThis as any).window = target;
    const seen: string[] = [];
    const off = onBotRespawn((slug) => seen.push(slug));

    assert.equal(notifyBotRespawn("nova"), true);
    assert.equal(notifyBotRespawn(""), false);
    assert.equal(notifyBotRespawn(undefined), false);
    assert.deepEqual(seen, ["nova"]);

    off();
    notifyBotRespawn("jax");
    assert.deepEqual(seen, ["nova"]);

    assert.equal(respawnVoiceFromEvent(new Event("x")), null);

    delete (globalThis as any).window;
  });

  it("BOT_RESPAWN_EVENT is correct", () => {
    assert.equal(BOT_RESPAWN_EVENT, "outposthub:bot-respawn");
  });
});

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { newSecret, secretHash } from "./dist/index.js";

// Test-only adapters. All times are explicit seconds. Inputs to the revocation
// adapter represent claims already authenticated by the host.
function registry(t) {
  const dir = mkdtempSync(join(tmpdir(), "directory-session-"));
  const open = () => new DatabaseSync(join(dir, "registry.sqlite"));
  let db = open();
  t.after(() => { db?.close(); rmSync(dir, { recursive: true, force: true }); });
  db.exec("CREATE TABLE live (digest TEXT PRIMARY KEY, owner TEXT, expiry INTEGER)");
  return {
    issue(row) {
      db.prepare("INSERT INTO live VALUES (?,?,?)").run(row.digest, row.owner, row.expiry);
      return row;
    },
    active(row, now) {
      return !!db.prepare("SELECT 1 FROM live WHERE digest=? AND owner=? AND expiry>?").get(row.digest, row.owner, now);
    },
    end(row, now, all) {
      // Authorize and delete in one statement, including for account-wide logout.
      const result = db.prepare(`DELETE FROM live WHERE owner=? AND (? OR digest=?)
        AND EXISTS (SELECT 1 FROM live WHERE digest=? AND owner=? AND expiry>?)`)
        .run(row.owner, Number(all), row.digest, row.digest, row.owner, now);
      return result.changes > 0;
    },
    cleanup(now) { db.prepare("DELETE FROM live WHERE expiry<=?").run(now); },
    close() { db.close(); db = null; },
    reopen() { db = open(); }
  };
}

function revocations() {
  const store = { generations: new Map(), ended: new Map() };
  let db = store;
  const generation = owner => db.generations.get(owner) ?? 0;
  return {
    issue(row) { return { ...row, generation: generation(row.owner) }; },
    active(row, now) {
      return row.expiry > now && row.generation === generation(row.owner) && !db.ended.has(row.digest);
    },
    end(row, now, all) {
      if (!this.active(row, now)) return false;
      if (all) db.generations.set(row.owner, row.generation + 1);
      else db.ended.set(row.digest, row.expiry);
      return true;
    },
    cleanup(now) {
      for (const [id, expiry] of db.ended) if (expiry <= now) db.ended.delete(id);
    },
    close() { db = null; },
    reopen() { db = store; }
  };
}

function sessionContract(create) {
  test(create.name + " preserves scope, revocation, expiry and safe cleanup", async t => {
    const adapter = create(t);
    let now = 100;
    const issue = async (scope = "one", subject = "alex", lifetime = 60) =>
      adapter.issue({ owner: JSON.stringify([scope, subject]), expiry: now + lifetime, digest: await secretHash(newSecret()) });
    const [first, second, other, peer, short] = await Promise.all([
      issue(), issue(), issue("two"), issue("one", "sam"), issue("one", "alex", 1)
    ]);
    assert.notEqual(first.digest, second.digest);
    assert.equal(await adapter.end(first, now, false), true);
    assert.equal(await adapter.active(first, now), false);
    assert.equal(await adapter.active(second, now), true);
    assert.equal(await adapter.end(first, now, true), false);
    now++;
    assert.equal(await adapter.active(short, now), false);
    assert.equal(await adapter.end(short, now, true), false);
    await adapter.cleanup(now);
    await adapter.close();
    await assert.rejects(async () => adapter.active(second, now));
    await assert.rejects(async () => adapter.end(second, now, true));
    await assert.rejects(() => issue());
    await adapter.reopen();
    assert.equal(await adapter.active(first, now), false);
    assert.equal(await adapter.active(second, now), true);
    const third = await issue();
    const attempts = await Promise.all([second, third].map(async row => adapter.end(row, now, true)));
    assert.equal(attempts.filter(Boolean).length, 1);
    const fresh = await issue();
    assert.equal(await adapter.end(second, now, true), false);
    await adapter.close();
    await adapter.reopen();
    for (const row of [first, second, third, short]) assert.equal(await adapter.active(row, now), false);
    for (const row of [peer, other, fresh]) assert.equal(await adapter.active(row, now), true);
    now = 160;
    await adapter.cleanup(now);
    assert.equal(await adapter.active(other, now), false);
    assert.equal(await adapter.active(fresh, now), true);
  });
}

sessionContract(registry);
sessionContract(revocations);

import test from "node:test";
import assert from "node:assert/strict";
import { isSupabaseConfigured } from "../../lib/supabase/config.js";

function withEnv(overrides, fn) {
  const previous = {};
  for (const key of Object.keys(overrides)) {
    previous[key] = process.env[key];
    if (overrides[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = overrides[key];
    }
  }
  try {
    return fn();
  } finally {
    for (const key of Object.keys(overrides)) {
      if (previous[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = previous[key];
      }
    }
  }
}

test.describe("lib/supabase/config.js — Environment Configuration Check", () => {
  test("returns true only when both Supabase URL and Publishable Key are present", () => {
    withEnv(
      {
        NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_key",
      },
      () => {
        assert.equal(isSupabaseConfigured(), true);
      }
    );
  });

  test("returns false when URL, Publishable Key, or both are missing", () => {
    withEnv(
      {
        NEXT_PUBLIC_SUPABASE_URL: undefined,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_key",
      },
      () => {
        assert.equal(isSupabaseConfigured(), false);
      }
    );

    withEnv(
      {
        NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
      },
      () => {
        assert.equal(isSupabaseConfigured(), false);
      }
    );

    withEnv(
      {
        NEXT_PUBLIC_SUPABASE_URL: undefined,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: undefined,
      },
      () => {
        assert.equal(isSupabaseConfigured(), false);
      }
    );
  });
});

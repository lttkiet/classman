import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_PASSWORD_POLICY,
  evaluatePassword,
  isPasswordValid,
  normalizePasswordPolicy,
  validatePasswordAgainstPolicy,
} from "../src/lib/password-policy.ts";
import { centerSchema } from "../src/lib/validation.ts";

test("normalizePasswordPolicy clamps length and reads center fields", () => {
  assert.deepEqual(normalizePasswordPolicy(null), DEFAULT_PASSWORD_POLICY);
  assert.deepEqual(
    normalizePasswordPolicy({
      passwordMinLength: 3,
      passwordRequireUppercase: true,
      passwordRequireLowercase: false,
      passwordRequireNumber: true,
      passwordRequireSpecial: false,
    }),
    {
      minLength: 6,
      requireUppercase: true,
      requireLowercase: false,
      requireNumber: true,
      requireSpecial: false,
    },
  );
});

test("evaluatePassword and validatePasswordAgainstPolicy enforce all configured rules", () => {
  const strictPolicy = {
    minLength: 10,
    requireUppercase: true,
    requireLowercase: true,
    requireNumber: true,
    requireSpecial: true,
  };

  assert.equal(isPasswordValid("short", strictPolicy), false);
  assert.equal(validatePasswordAgainstPolicy("short", strictPolicy), "Password must be at least 10 characters.");
  assert.equal(validatePasswordAgainstPolicy("alllowercase1!", strictPolicy), "Password must include at least one uppercase letter.");
  assert.equal(validatePasswordAgainstPolicy("ALLUPPERCASE1!", strictPolicy), "Password must include at least one lowercase letter.");
  assert.equal(validatePasswordAgainstPolicy("NoNumbersHere!", strictPolicy), "Password must include at least one number.");
  assert.equal(validatePasswordAgainstPolicy("NoSpecials1234", strictPolicy), "Password must include at least one special character.");

  const checks = evaluatePassword("StrongPass1!", strictPolicy);
  assert.equal(checks.length, 5);
  assert.equal(checks.every((item) => item.passed), true);
  assert.equal(isPasswordValid("StrongPass1!", strictPolicy), true);
  assert.equal(validatePasswordAgainstPolicy("StrongPass1!", strictPolicy), null);
});

test("centerSchema validates password policy bounds", () => {
  assert.equal(centerSchema.partial().safeParse({ passwordMinLength: 12, passwordRequireSpecial: true }).success, true);
  assert.equal(centerSchema.partial().safeParse({ passwordMinLength: 4 }).success, false);
  assert.equal(centerSchema.partial().safeParse({ passwordMinLength: 200 }).success, false);
});

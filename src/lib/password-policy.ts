export type PasswordPolicy = {
  minLength: number;
  requireUppercase: boolean;
  requireLowercase: boolean;
  requireNumber: boolean;
  requireSpecial: boolean;
};

export const DEFAULT_PASSWORD_POLICY: PasswordPolicy = {
  minLength: 8,
  requireUppercase: false,
  requireLowercase: false,
  requireNumber: false,
  requireSpecial: false,
};

export type PasswordCheckItem = {
  id: "minLength" | "uppercase" | "lowercase" | "number" | "special";
  labelKey: string;
  labelParams?: Record<string, string | number>;
  passed: boolean;
};

export function normalizePasswordPolicy(
  input?: Partial<{
    minLength: number;
    requireUppercase: boolean;
    requireLowercase: boolean;
    requireNumber: boolean;
    requireSpecial: boolean;
    passwordMinLength: number;
    passwordRequireUppercase: boolean;
    passwordRequireLowercase: boolean;
    passwordRequireNumber: boolean;
    passwordRequireSpecial: boolean;
  }> | null,
): PasswordPolicy {
  const rawMin = input?.minLength ?? input?.passwordMinLength ?? DEFAULT_PASSWORD_POLICY.minLength;
  const minLength = Number.isFinite(rawMin) ? Math.min(128, Math.max(6, Math.trunc(rawMin))) : DEFAULT_PASSWORD_POLICY.minLength;
  return {
    minLength,
    requireUppercase: Boolean(input?.requireUppercase ?? input?.passwordRequireUppercase ?? false),
    requireLowercase: Boolean(input?.requireLowercase ?? input?.passwordRequireLowercase ?? false),
    requireNumber: Boolean(input?.requireNumber ?? input?.passwordRequireNumber ?? false),
    requireSpecial: Boolean(input?.requireSpecial ?? input?.passwordRequireSpecial ?? false),
  };
}

export function evaluatePassword(password: string, policy: PasswordPolicy): PasswordCheckItem[] {
  const normalized = normalizePasswordPolicy(policy);
  const items: PasswordCheckItem[] = [
    {
      id: "minLength",
      labelKey: "At least {min} characters",
      labelParams: { min: normalized.minLength },
      passed: password.length >= normalized.minLength,
    },
  ];
  if (normalized.requireUppercase) {
    items.push({
      id: "uppercase",
      labelKey: "At least one uppercase letter (A-Z)",
      passed: /[A-Z]/.test(password),
    });
  }
  if (normalized.requireLowercase) {
    items.push({
      id: "lowercase",
      labelKey: "At least one lowercase letter (a-z)",
      passed: /[a-z]/.test(password),
    });
  }
  if (normalized.requireNumber) {
    items.push({
      id: "number",
      labelKey: "At least one number (0-9)",
      passed: /[0-9]/.test(password),
    });
  }
  if (normalized.requireSpecial) {
    items.push({
      id: "special",
      labelKey: "At least one special character",
      passed: /[^A-Za-z0-9]/.test(password),
    });
  }
  return items;
}

export function isPasswordValid(password: string, policy: PasswordPolicy): boolean {
  return evaluatePassword(password, policy).every((item) => item.passed);
}

export function validatePasswordAgainstPolicy(password: string, policy: PasswordPolicy): string | null {
  const normalized = normalizePasswordPolicy(policy);
  if (password.length < normalized.minLength) {
    return `Password must be at least ${normalized.minLength} characters.`;
  }
  if (normalized.requireUppercase && !/[A-Z]/.test(password)) {
    return "Password must include at least one uppercase letter.";
  }
  if (normalized.requireLowercase && !/[a-z]/.test(password)) {
    return "Password must include at least one lowercase letter.";
  }
  if (normalized.requireNumber && !/[0-9]/.test(password)) {
    return "Password must include at least one number.";
  }
  if (normalized.requireSpecial && !/[^A-Za-z0-9]/.test(password)) {
    return "Password must include at least one special character.";
  }
  return null;
}

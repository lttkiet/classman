import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { parse } from "yaml";

const root = path.resolve(import.meta.dirname, "..");
const specFile = path.join(root, "openapi.yaml");
const apiDir = path.join(root, "src/app/api");

type Operation = {
  operationId?: string;
  tags?: string[];
  responses?: Record<string, unknown>;
  parameters?: Array<{ name?: string; in?: string; required?: boolean }>;
};

type PathItem = Record<string, unknown> & {
  parameters?: Array<{ name?: string; in?: string; required?: boolean }>;
};

const httpMethods = ["get", "post", "put", "patch", "delete", "options", "head", "trace"] as const;

function readSpec() {
  return parse(readFileSync(specFile, "utf8"), { uniqueKeys: true });
}

function routeFiles(dir = apiDir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) return routeFiles(target);
    return entry.name === "route.ts" ? [target] : [];
  });
}

function specPathForRoute(file: string) {
  const relative = path.relative(apiDir, path.dirname(file)).split(path.sep);
  const segments = relative.map((segment) => {
    if (segment === "[...all]") return "{path}";
    const dynamic = segment.match(/^\[([^\]]+)\]$/);
    return dynamic ? `{${dynamic[1]}}` : segment;
  });
  return `/${segments.join("/")}`;
}

function exportedMethods(file: string) {
  const source = readFileSync(file, "utf8");
  const methods = new Set<string>();
  for (const match of source.matchAll(/export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\b/g)) {
    methods.add(match[1].toLowerCase());
  }
  for (const match of source.matchAll(/export\s+const\s+(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\s*=/g)) {
    methods.add(match[1].toLowerCase());
  }
  for (const match of source.matchAll(/export\s*\{([^}]+)\}\s*from/g)) {
    for (const name of match[1].split(",").map((item) => item.trim().split(/\s+as\s+/).pop())) {
      if (name && /^(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)$/.test(name)) methods.add(name.toLowerCase());
    }
  }
  return [...methods].sort();
}

function collectRefs(node: unknown, at = "$"): Array<{ at: string; ref: string }> {
  if (Array.isArray(node)) return node.flatMap((item, index) => collectRefs(item, `${at}[${index}]`));
  if (!node || typeof node !== "object") return [];
  return Object.entries(node as Record<string, unknown>).flatMap(([key, value]) => {
    if (key === "$ref" && typeof value === "string") return [{ at, ref: value }];
    return collectRefs(value, `${at}.${key}`);
  });
}

function resolvePointer(document: unknown, ref: string) {
  return ref
    .slice(2)
    .split("/")
    .map((part) => part.replaceAll("~1", "/").replaceAll("~0", "~"))
    .reduce<unknown>((current, part) => {
      assert.ok(current && typeof current === "object" && part in current, `Unresolvable $ref: ${ref}`);
      return (current as Record<string, unknown>)[part];
    }, document);
}

test("the spec is OpenAPI 3.2 with valid, unique references", () => {
  const spec = readSpec();
  assert.match(spec.openapi, /^3\.2\./);
  assert.ok(spec.info?.title);
  assert.ok(spec.info?.version);

  const refs = collectRefs(spec);
  assert.ok(refs.length > 0);
  for (const { ref } of refs) {
    assert.ok(ref.startsWith("#/"), `Only local references are supported: ${ref}`);
    assert.ok(resolvePointer(spec, ref));
  }
});

test("every documented operation has an id, tag and success response", () => {
  const spec = readSpec();
  const operationIds = new Set<string>();

  for (const [route, item] of Object.entries(spec.paths as Record<string, PathItem>)) {
    const templateParams = [...route.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]);
    for (const method of httpMethods) {
      const operation = item[method] as Operation | undefined;
      if (!operation) continue;
      assert.ok(operation.operationId, `${method.toUpperCase()} ${route} is missing operationId`);
      assert.ok(!operationIds.has(operation.operationId), `Duplicate operationId: ${operation.operationId}`);
      operationIds.add(operation.operationId);
      assert.ok(operation.tags?.length, `${method.toUpperCase()} ${route} is missing tags`);
      assert.ok(operation.responses, `${method.toUpperCase()} ${route} is missing responses`);

      const statuses = Object.keys(operation.responses ?? {});
      assert.ok(
        statuses.some((status) => /^2\d\d$/.test(status) || status === "2XX"),
        `${method.toUpperCase()} ${route} has no 2xx response`,
      );

      for (const parameter of templateParams) {
        const declared = [...(item.parameters ?? []), ...(operation.parameters ?? [])]
          .map((candidate) => ("$ref" in candidate ? (resolvePointer(spec, String((candidate as { $ref: string }).$ref)) as typeof candidate) : candidate))
          .some((candidate) => candidate.in === "path" && candidate.name === parameter && candidate.required === true);
        assert.ok(declared, `${method.toUpperCase()} ${route} does not declare path parameter {${parameter}}`);
      }
    }
  }
});

test("every Next.js route handler is documented", () => {
  const spec = readSpec();
  const documented = spec.paths as Record<string, PathItem>;
  const missing: string[] = [];
  const undocumented: string[] = [];

  for (const file of routeFiles()) {
    const route = specPathForRoute(file);
    const item = documented[route];
    for (const method of exportedMethods(file)) {
      if (!item || !item[method]) missing.push(`${method.toUpperCase()} ${route} (${path.relative(root, file)})`);
    }
  }

  for (const [route, item] of Object.entries(documented)) {
    for (const method of httpMethods) {
      if (!item[method]) continue;
      const routeFile = routeFiles().find((file) => specPathForRoute(file) === route);
      if (!routeFile) undocumented.push(`${method.toUpperCase()} ${route}`);
      else if (!exportedMethods(routeFile).includes(method)) undocumented.push(`${method.toUpperCase()} ${route} (${path.relative(root, routeFile)})`);
    }
  }

  assert.deepEqual(missing, [], `Handlers missing from openapi.yaml:\n${missing.join("\n")}`);
  assert.deepEqual(undocumented, [], `Spec operations without handlers:\n${undocumented.join("\n")}`);
});

test("response schemas match partial handler projections", () => {
  const spec = readSpec();
  const schemas = spec.components.schemas as Record<string, unknown>;
  type RefNode = { $ref: string };

  // ClassDetail learners are a {id,name,level} projection, not full Student records.
  const classDetail = schemas.ClassDetail as {
    allOf: Array<{ properties: { learners: { items: { properties: { learner: RefNode } } } } }>;
  };
  assert.equal(
    classDetail.allOf[1].properties.learners.items.properties.learner.$ref,
    "#/components/schemas/StudentSummary",
  );

  // The fee ledger selects payments without learnerId.
  const payment = schemas.Payment as { required: string[] };
  assert.ok(!payment.required.includes("learnerId"), "Payment must not require learnerId");

  // Student history embeds message authors as {name} only.
  const message = schemas.Message as { properties: { author: RefNode } };
  assert.equal(message.properties.author.$ref, "#/components/schemas/MessageAuthor");

  // A PATCH on an assignment target returns the target without its assignment relation.
  const target = schemas.AssignmentTarget as { required: string[] };
  assert.ok(!target.required.includes("assignment"), "AssignmentTarget must not require assignment");
  type AssignmentResponse = {
    content: {
      "application/json": {
        schema: { properties: { data: { oneOf: unknown } } };
      };
    };
  };
  for (const route of ["/v1/assignments/{id}", "/v1/homework/{id}"]) {
    for (const method of ["get", "patch"]) {
      const response = spec.paths[route][method].responses?.["200"] as AssignmentResponse;
      assert.deepEqual(
        response.content["application/json"].schema.properties.data.oneOf,
        [
          { $ref: "#/components/schemas/AssignmentTarget" },
          { $ref: "#/components/schemas/Assignment" },
        ],
        `${method.toUpperCase()} ${route} must allow an assignment target or an assignment`,
      );
    }
  }

  // Library class choices embed a grade with a name only.
  const libraryClass = schemas.LibraryClassRef as {
    properties: { grade: { oneOf: Array<{ required: string[] }> } };
  };
  assert.equal(libraryClass.properties.grade.oneOf[0].required.join(","), "name");
});

test("the spec covers the whole versioned API surface", () => {
  const spec = readSpec();
  const operations = Object.entries(spec.paths as Record<string, PathItem>).flatMap(([route, item]) =>
    httpMethods.filter((method) => item[method]).map((method) => `${method.toUpperCase()} ${route}`),
  );
  assert.ok(operations.length >= 95, `Expected at least 95 documented operations, found ${operations.length}`);
  assert.ok(operations.some((operation) => operation.startsWith("POST /v1/students")));
  assert.ok(operations.some((operation) => operation.startsWith("PUT /v1/sessions/{id}/attendance")));
  assert.ok(operations.some((operation) => operation.startsWith("POST /auth/{path}")));
});

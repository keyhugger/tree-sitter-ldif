import assert from "node:assert";
import { test } from "node:test";
import Parser from "tree-sitter";

test("can load grammar", async () => {
  const parser = new Parser();
  await assert.doesNotReject(async () => {
    const { default: language } = await import("./index.js");
    parser.setLanguage(language);
  });
});

test("can parse LDIF", async () => {
  const { default: language } = await import("./index.js");
  const parser = new Parser();
  parser.setLanguage(language);
  const tree = parser.parse(
    "dn: cn=Barbara Jensen,dc=example,dc=com\n" +
    "changetype: modify\n" +
    "replace: telephoneNumber\n" +
    "telephoneNumber: +1 408 555 1212\n" +
    "-\n",
  );
  assert.equal(tree.rootNode.hasError, false);
  assert.equal(tree.rootNode.firstChild.type, "change_record");
});

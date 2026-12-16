# tree-sitter-ldif

A [tree-sitter](https://tree-sitter.github.io/) grammar for **LDIF**, the LDAP
Data Interchange Format.

It covers the whole of [RFC 2849](https://datatracker.ietf.org/doc/html/rfc2849):
content records and change records (`add`, `delete`, `modify`, `modrdn` /
`moddn`), controls, base64 and URL values, attribute options, comments and
line folding. Distinguished names are parsed down to their components, as
described in [RFC 4514](https://datatracker.ietf.org/doc/html/rfc4514).

```ldif
version: 1

# Add a new entry
dn: cn=Fiona Jensen, ou=Marketing, dc=airius, dc=com
changetype: add
objectclass: top
objectclass: person
cn: Fiona Jensen
jpegphoto:< file:///usr/local/directory/photos/fiona.jpg

dn: cn=Paula Jensen, ou=Product Development, dc=airius, dc=com
changetype: modify
replace: telephonenumber
telephonenumber: +1 408 555 1234
-
```

## What is supported

| Construct | RFC | Example |
| --- | --- | --- |
| Version line | 2849 | `version: 1` |
| Content records | 2849 | `dn: ...` followed by `attr: value` lines |
| Change record `add` | 2849 | `changetype: add` |
| Change record `delete` | 2849 | `changetype: delete` |
| Change record `modify` with `add:`, `delete:`, `replace:` | 2849 | `replace: mail` ... `-` |
| `increment:` modify operation | 4525 | `increment: uidNumber` |
| Change record `modrdn` / `moddn` with `newrdn`, `deleteoldrdn`, `newsuperior` | 2849 | `changetype: modrdn` |
| Controls, with criticality and value | 2849 | `control: 1.2.840.113556.1.4.805 true` |
| Plain values | 2849 | `cn: Barbara Jensen` |
| Base64 values and base64 DNs | 2849 | `userPassword:: e1NTSEF9` |
| URL values | 2849 | `jpegphoto:< file:///photo.jpg` |
| Attribute options | 2849 / 4512 | `cn;lang-en: Babs` |
| Numeric OID attribute types | 2849 | `2.5.4.3: Babs` |
| Comments, folded comments | 2849 | `# a comment` |
| Line folding (a line break followed by one space) | 2849 | see below |
| DN components, multi-valued RDNs, escapes, hex strings | 4514 | `cn=Jane\, Smith+uid=js,dc=example` |
| Quoted DN values and `;` as RDN separator | 2253 (legacy) | `cn="Doe, John";dc=example` |
| `LF` and `CR LF` line endings, missing final newline | – | |

### Deliberate leniencies

The grammar is meant for editors, so it accepts some input that is common in
practice even though RFC 2849 does not allow it:

- Keywords are case-insensitive (`DN:`, `changeType: Modify`, `Replace:`), as
  ABNF string literals are.
- Content records and change records may be mixed in one file.
- Records may follow each other without a blank line: a `dn:` line always
  starts a new record.
- The `-` line after the **last** mod-spec of a `modify` record may be left
  out, as OpenLDAP's `ldapmodify` allows.
- A `dn:` line may be followed by no attribute at all.
- Attribute names may contain `_`.

### Known limitations

- Line folding is supported between tokens and inside values, DN values,
  base64 strings, URLs and comments. A fold in the middle of a keyword or an
  attribute name (for example `descri\n ption: x`) is not recognised.
- The contents of base64 values are not decoded, so a base64 DN (`dn:: ...`) is
  a `base64_string`, not a `distinguished_name`.
- Only syntax is checked. For example, the grammar does not check that the
  attribute lines of a mod-spec use the attribute named on its `add:` /
  `replace:` line.

## Syntax tree

```ldif
dn: cn=Jane\, Smith,dc=example
changetype: modify
replace: mail;lang-en
mail;lang-en: jane@example.com
-
```

parses to

```query
(source_file
  (change_record
    (dn_spec
      dn: (distinguished_name
        (relative_distinguished_name
          (attribute_type_and_value
            type: (attribute_type)
            value: (attribute_value
              (escape_sequence))))
        (relative_distinguished_name
          (attribute_type_and_value
            type: (attribute_type)
            value: (attribute_value)))))
    change: (change_modify
      (mod_spec
        attribute: (attribute_description
          type: (attribute_type)
          (option))
        (attrval_spec
          attribute: (attribute_description
            type: (attribute_type)
            (option))
          value: (value))))))
```

### Node types

| Node | Description | Fields |
| --- | --- | --- |
| `source_file` | The whole file | |
| `version_spec` | `version: 1` | `version` |
| `content_record` | A `dn:` line followed by attribute lines | |
| `change_record` | A `dn:` line, optional controls and a change | `change` |
| `dn_spec` | The `dn:` / `dn::` line | `dn` (`distinguished_name` or `base64_string`) |
| `control` | A `control:` line | `type` (`oid`), `criticality`, `value` |
| `change_add` | `changetype: add` and the attributes of the new entry | |
| `change_delete` | `changetype: delete` | |
| `change_modify` | `changetype: modify` and its `mod_spec`s | |
| `change_moddn` | `changetype: modrdn` / `moddn` | |
| `newrdn` | `newrdn:` / `newrdn::` line | `rdn` |
| `deleteoldrdn` | `deleteoldrdn: 0` or `1` | `value` (`boolean_flag`) |
| `newsuperior` | `newsuperior:` / `newsuperior::` line | `dn` |
| `mod_spec` | `add:` / `delete:` / `replace:` / `increment:` block | `operation` (the keyword), `attribute` |
| `attrval_spec` | An `attribute: value` line | `attribute`, `value` |
| `attribute_description` | Attribute type with options, e.g. `cn;lang-en` | `type` |
| `attribute_type` | Attribute name or numeric OID | |
| `option` | An attribute option, e.g. `lang-en` | |
| `value` | A plain (`:`) value | |
| `base64_string` | A base64 (`::`) value | |
| `url` | A URL (`:<`) value | |
| `distinguished_name` | A DN, made of RDNs | |
| `relative_distinguished_name` | An RDN, made of `type=value` pairs joined by `+` | |
| `attribute_type_and_value` | `cn=Jane` | `type`, `value` |
| `attribute_value` | The value of a DN component | |
| `escape_sequence` | `\,`, `\C4` ... inside a DN value | |
| `hex_string` | `#04024869` DN value | |
| `quoted_string` | `"Doe, John"` DN value | |
| `oid` | Control type | |
| `criticality` | `true` / `false` of a control | |
| `boolean_flag` | `0` / `1` of `deleteoldrdn` | |
| `comment` | A comment line, including folded continuation lines | |

The complete list is in [`src/node-types.json`](src/node-types.json).

## Highlighting

[`queries/highlights.scm`](queries/highlights.scm) uses these captures:

| Capture | Used for |
| --- | --- |
| `@comment` | comments |
| `@keyword` | `version`, `dn`, `control`, `changetype`, `newrdn`, `deleteoldrdn`, `newsuperior` |
| `@keyword.operator` | change types (`add`, `modify`, ...) and modify operations (`add:`, `replace:`, ...) |
| `@property` | attribute names |
| `@attribute` | attribute options |
| `@variable.member` | attribute types inside a DN |
| `@string`, `@string.special`, `@string.special.url`, `@string.escape` | values |
| `@number` | version, OIDs, DN hex strings |
| `@boolean` | control criticality, `deleteoldrdn` flag |
| `@operator`, `@punctuation.delimiter`, `@punctuation.special` | `=`, `:`, `,`, `-` ... |

## Usage

### Command line

```bash
npm install -g tree-sitter-cli
```

```bash
tree-sitter parse examples/all-features.ldif
```

```bash
tree-sitter highlight examples/all-features.ldif
```

### Node.js

```js
import Parser from "tree-sitter";
import Ldif from "tree-sitter-ldif";

const parser = new Parser();
parser.setLanguage(Ldif);
const tree = parser.parse("dn: cn=a,dc=example\ncn: a\n");
console.log(tree.rootNode.toString());
```

### Rust

```toml
[dependencies]
tree-sitter = "0.27"
tree-sitter-ldif = { git = "https://github.com/keyhugger/tree-sitter-ldif" }
```

```rust
let mut parser = tree_sitter::Parser::new();
parser.set_language(&tree_sitter_ldif::LANGUAGE.into())?;
let tree = parser.parse("dn: cn=a,dc=example\ncn: a\n", None).unwrap();
```

`tree_sitter_ldif::HIGHLIGHTS_QUERY` holds the highlight query.

### C

`make` builds `libtree-sitter-ldif.a` and `libtree-sitter-ldif.so`, and
`make install` installs them together with
`bindings/c/tree_sitter/tree-sitter-ldif.h` and a pkg-config file. CMake is
supported as well.

## Development

You need [tree-sitter-cli](https://github.com/tree-sitter/tree-sitter/tree/master/crates/cli)
(0.25 or later), a C compiler and, for the bindings, Node.js or Rust.
[`just`](https://github.com/casey/just) is optional; the recipes are in the
[`justfile`](justfile).

```bash
tree-sitter generate   # regenerate src/ from grammar.js (just gen)
```

```bash
tree-sitter test       # corpus and highlight tests (just test)
```

```bash
tree-sitter fuzz       # incremental parsing against random edits (just fuzz)
```

```bash
cargo test && npm install && npm test   # binding tests (just test-bindings)
```

### Layout

| Path | Contents |
| --- | --- |
| `grammar.js` | The grammar. Each rule quotes the RFC 2849 ABNF it implements. |
| `src/scanner.c` | External scanner for line endings, blank lines and comments |
| `src/parser.c`, `src/*.json`, `src/tree_sitter/` | Generated by `tree-sitter generate`; do not edit |
| `queries/highlights.scm` | Highlight query |
| `test/corpus/` | Parse tests, one file per topic |
| `test/highlight/` | Highlight tests |
| `examples/` | Sample LDIF files |
| `bindings/` | Node.js, Rust and C bindings |

### How line handling works

LDIF is line oriented, which tree-sitter's regular lexer cannot express on its
own, so [`src/scanner.c`](src/scanner.c) produces three tokens:

- `_eol`: the end of a logical line. This is a line break that is **not**
  followed by a space, or the end of the file, so a missing final newline is
  fine.
- `_blank_line`: an empty or whitespace-only line, which ends a record.
- `comment`: a line starting with `#` in column 0, with its folded
  continuation lines and its line break. Comments are extras, so they can
  appear between any two lines. A `#` anywhere else (in a value, or as a DN hex
  string) is not a comment.

A folded line (a line break followed by one space) is whitespace between
tokens, and the value tokens (`value`, `base64_string`, `url`, DN values)
accept folds inside them.

Keywords use tree-sitter's keyword extraction (`word: $ => $.attribute_type`),
so a word is only treated as a keyword where the keyword is valid. That is why
`add: x` is an attribute line inside a content record but starts a mod-spec
inside a `modify` record.

### Adding a test

Add a case to the matching file in `test/corpus/`, run
`tree-sitter test --update --show-fields`, and review the generated tree.
Mark a case that must fail to parse with `:error` under its title (see
`test/corpus/errors.txt`).

## References

- [RFC 2849](https://datatracker.ietf.org/doc/html/rfc2849): The LDAP Data Interchange Format (LDIF)
- [RFC 4514](https://datatracker.ietf.org/doc/html/rfc4514): String Representation of Distinguished Names
- [RFC 4525](https://datatracker.ietf.org/doc/html/rfc4525): Modify-Increment Extension
- [RFC 4512](https://datatracker.ietf.org/doc/html/rfc4512): Directory Information Models (attribute descriptions)

## License

[MIT](LICENSE)

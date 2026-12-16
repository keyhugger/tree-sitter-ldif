# tree-sitter-ldif

A [tree-sitter](https://tree-sitter.github.io/) grammar for **LDIF**, the LDAP
Data Interchange Format, and for **LDAP schema definitions**.

It covers the whole of [RFC 2849](https://datatracker.ietf.org/doc/html/rfc2849):
content records and change records (`add`, `delete`, `modify`, `modrdn` /
`moddn`), controls, base64 and URL values, attribute options, comments and
line folding. Distinguished names are parsed down to their components, as
described in [RFC 4514](https://datatracker.ietf.org/doc/html/rfc4514).

Schema definitions ([RFC 4512](https://datatracker.ietf.org/doc/html/rfc4512#section-4.1))
are parsed too, both inside LDIF (`attributeTypes:`, `objectClasses:`,
OpenLDAP's `olcAttributeTypes:` ...) and in OpenLDAP `.schema` files. See
[Schemas](#schemas).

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
| Line folding (a line break followed by one space), anywhere, even inside a word | 2849 | see [How line handling works](#how-line-handling-works) |
| DN components, multi-valued RDNs, escapes, hex strings | 4514 | `cn=Jane\, Smith+uid=js,dc=example` |
| Quoted DN values and `;` as RDN separator | 2253 (legacy) | `cn="Doe, John";dc=example` |
| `LF` and `CR LF` line endings, missing final newline | – | |
| Schema definitions in LDIF | 4512 | `attributeTypes: ( 2.5.4.3 NAME 'cn' SUP name )` |
| OpenLDAP `.schema` files | – | `objectclass ( 2.5.6.6 NAME 'person' ... )` |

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
- Attribute names may contain `_`.
- For schema leniencies, see [Schemas](#schemas).

### Known limitations

- The contents of base64 values are not decoded, so a base64 DN (`dn:: ...`) is
  a `base64_string`, not a `distinguished_name`.
- Only syntax is checked. For example, the grammar does not check that the
  attribute lines of a mod-spec use the attribute named on its `add:` /
  `replace:` line.

## Schemas

LDAP schema definitions use the syntax of
[RFC 4512, section 4.1](https://datatracker.ietf.org/doc/html/rfc4512#section-4.1):

```
( 2.5.4.41 NAME 'name' EQUALITY caseIgnoreMatch SYNTAX 1.3.6.1.4.1.1466.115.121.1.15{32768} )
```

The grammar parses them in two places.

**In LDIF**, the values of these attributes are parsed as definitions (the
names are case-insensitive):

| Attributes | Where |
| --- | --- |
| `attributeTypes`, `objectClasses`, `ldapSyntaxes`, `matchingRules`, `matchingRuleUse`, `dITContentRules`, `dITStructureRules`, `nameForms` | The subschema entry (`cn=Subschema`), as returned by `ldapsearch` and used by most servers |
| `olcAttributeTypes`, `olcObjectClasses`, `olcLdapSyntaxes`, `olcDitContentRules` | OpenLDAP `cn=config` schema entries (`slapd.d/cn=config/cn=schema/*.ldif`) |

```ldif
dn: cn={0}core,cn=schema,cn=config
olcAttributeTypes: {0}( 2.5.4.41 NAME 'name' EQUALITY caseIgnoreMatch
  SYNTAX 1.3.6.1.4.1.1466.115.121.1.15{32768} X-ORIGIN 'RFC 4519' )
```

```query
(attrval_spec
  attribute: (attribute_description
    type: (attribute_type))
  index: (ordered_index)
  value: (schema_definition
    oid: (oid)
    (schema_element
      value: (qdstring))
    (schema_element
      value: (descr))
    (schema_element
      value: (oid)
      length: (syntax_length))
    (schema_element
      keyword: (extension_name)
      value: (qdstring))))
```

Each `schema_element` has a `keyword` field with the keyword (`NAME`,
`EQUALITY`, ...) and, unless it is a flag like `SINGLE-VALUE`, a `value` field.
The keywords are anonymous nodes, so a query can match them by name. This
query finds the names of all definitions that have a single name:

```query
(schema_element
  keyword: "NAME"
  value: (qdstring) @name)
```

**OpenLDAP `.schema` files** (the `include` files of `slapd.conf`) are parsed as
well, with their `attributetype`, `objectclass`, `ldapsyntax`,
`ditcontentrule` and `objectidentifier` directives. Definitions may span
several lines as long as the continuation lines are indented, and may contain
commented out lines.

```
objectidentifier OLcfg 1.3.6.1.4.1.4203.1.12.2

objectclass ( 2.5.6.6 NAME 'person'
	SUP top STRUCTURAL
	MUST ( sn $ cn ) )
```

```query
(source_file
  (object_identifier_macro
    name: (descr)
    oid: (oid))
  (schema_directive
    definition: (schema_definition
      oid: (oid)
      (schema_element
        value: (qdstring))
      (schema_element
        value: (descr))
      (schema_element)
      (schema_element
        value: (oid_list
          (descr)
          (descr))))))
```

A file is either LDIF or a `.schema` file. Mixing the two is a syntax error,
which keeps `objectclass` an ordinary attribute name in LDIF.

### Supported schema elements

| Keyword | Value | Node |
| --- | --- | --- |
| `NAME` | one quoted name or a list | `qdstring`, `qdstring_list` |
| `DESC` | quoted string | `qdstring` |
| `SUP`, `MUST`, `MAY`, `APPLIES`, `AUX`, `NOT` | one OID or a list | `oid`, `descr`, `oid_macro`, `oid_list` |
| `EQUALITY`, `ORDERING`, `SUBSTR`, `FORM`, `OC` | one OID | `oid`, `descr`, `oid_macro` |
| `SYNTAX` | OID with an optional `{length}` | `oid` and `syntax_length` |
| `USAGE` | `userApplications`, `directoryOperation`, ... | `usage` |
| `OBSOLETE`, `SINGLE-VALUE`, `COLLECTIVE`, `NO-USER-MODIFICATION`, `ABSTRACT`, `STRUCTURAL`, `AUXILIARY` | none | |
| `X-...` extensions | one quoted string or a list | `extension_name`, `qdstring`, `qdstring_list` |

### Schema leniencies and limitations

- One `schema_definition` rule covers every kind of definition, so the grammar
  does not check which elements a kind allows (for example `MUST` in an
  attribute type is accepted).
- The definition's own OID may be a name or an OpenLDAP OID macro
  (`OLcfgGlAt:13`), not only a numeric OID.
- In OID lists the `$` separators are optional, so DIT structure rule lists
  (`SUP ( 1 3 )`) parse.
- A schema attribute whose value is not a definition (`objectClasses: top`) is
  parsed as a plain `value`. A value that starts with `(` but is malformed is
  a syntax error.
- Extension names must start with `X-`; any other unknown keyword is a syntax
  error.
- In `.schema` files, a blank line inside a definition is not supported.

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
| `schema_definition` | An RFC 4512 definition, `( oid ... )` | `oid` |
| `schema_element` | One keyword of a definition with its value | `keyword`, `value`, `length` |
| `ordered_index` | OpenLDAP `{0}` prefix of a definition value; field `index` of `attrval_spec` | |
| `descr`, `oid_macro` | A name used as an OID, an OpenLDAP OID macro (`OLcfgAt:1`) | |
| `oid_list`, `qdstring`, `qdstring_list` | Values of schema elements | |
| `extension_name`, `usage`, `syntax_length` | `X-ORIGIN`, `USAGE` value, `{32768}` of `SYNTAX` | |
| `schema_directive` | `.schema` file `attributetype ( ... )`, `objectclass ( ... )`, ... | `kind`, `definition` |
| `object_identifier_macro` | `.schema` file `objectidentifier <name> <oid>` | `name`, `oid` |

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
| `@number` | version, OIDs, DN hex strings, `{0}` indexes, syntax lengths |
| `@boolean` | control criticality, `deleteoldrdn` flag |
| `@operator`, `@punctuation.delimiter`, `@punctuation.special`, `@punctuation.bracket` | `=`, `:`, `,`, `-`, `(`, `$` ... |
| `@keyword` | also schema keywords (`NAME`, `SUP`, ...) and `.schema` directives |
| `@type` | names used as OIDs in schema definitions (`top`, `caseIgnoreMatch`) |
| `@attribute` | also schema extension names (`X-ORIGIN`) |
| `@constant`, `@constant.builtin` | OID macros, `USAGE` values |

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

Files ending in `.ldif` and `.schema` are recognised.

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
own, so [`src/scanner.c`](src/scanner.c) produces four tokens:

- `_eol`: the end of a logical line. This is a line break that is **not**
  followed by a space, or the end of the file, so a missing final newline is
  fine.
- `_blank_line`: an empty or whitespace-only line, which ends a record.
- `comment`: a line starting with `#` in column 0, with its folded
  continuation lines and its line break. Comments are extras, so they can
  appear between any two lines. A `#` anywhere else (in a value, or as a DN hex
  string) is not a comment.
- `_continuation`: a line break inside a multi-line `.schema` definition,
  followed by an indented line or a comment line. The scanner remembers that
  it is inside such a definition (its only state), so that a comment line
  there does not swallow the indented line after it as a folded comment.

Folding (a line break followed by one space) can split the text anywhere:
`ldapsearch` and `slapcat` fold at column 76, often in the middle of a word or
an OID. A fold between tokens is whitespace, and every token accepts a fold
between any two of its characters (the `FOLD_IN` helper in `grammar.js`), so
`descri`, line break, ` ption: x` is the attribute `description`.

Keywords use tree-sitter's keyword extraction (`word: $ => $._identifier`),
so a word is only treated as a keyword where the keyword is valid. That is why
`add: x` is an attribute line inside a content record but starts a mod-spec
inside a `modify` record, and why `NAME` is only a keyword inside a schema
definition.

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

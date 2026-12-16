/**
 * @file LDIF (LDAP Data Interchange Format) grammar for tree-sitter
 * @author KKMP <kevinmeejach@gmail.com>
 * @license MIT
 *
 * Specification:
 *   RFC 2849 - The LDAP Data Interchange Format (LDIF)
 *              https://datatracker.ietf.org/doc/html/rfc2849
 *   RFC 4514 - String Representation of Distinguished Names
 *              https://datatracker.ietf.org/doc/html/rfc4514
 *   RFC 4525 - Modify-Increment Extension (`increment:` mod-spec)
 *              https://datatracker.ietf.org/doc/html/rfc4525
 *   RFC 4512 - Directory Information Models, section 4.1 (schema
 *              definitions such as `attributeTypes: ( 2.5.4.3 NAME 'cn' ... )`)
 *              https://datatracker.ietf.org/doc/html/rfc4512
 *
 * Besides LDIF, the grammar also reads OpenLDAP `.schema` files
 * (`attributetype ( ... )`, `objectclass ( ... )`, `objectidentifier ...`).
 *
 * LDIF is line oriented, so newlines are significant. Line handling is done
 * by the external scanner in `src/scanner.c`:
 *
 *   - `_eol`         the end of a logical line (a line break that is NOT
 *                    followed by a single space, or the end of the file);
 *   - `_blank_line`  an empty (or whitespace only) line, which separates
 *                    records;
 *   - `comment`      a line starting with `#` in column 0, including its
 *                    folded continuation lines and its line break;
 *   - `_continuation` a line break inside an OpenLDAP `.schema` definition
 *                    (followed by an indented line or a comment line).
 *
 * Folded lines (a line break followed by one space) may split the text
 * anywhere, even in the middle of a word: ldapsearch and slapcat fold at
 * column 76. A fold between tokens is whitespace, and every token accepts a
 * fold between any two of its characters (see `FOLD_IN`).
 */

/// <reference types="tree-sitter-cli/dsl" />
// @ts-check

// A line break followed by one space: RFC 2849 line folding.
const FOLD = /\r?\n /;

// An optional fold, to put between the characters of a token.
const FOLD_IN = String.raw`(\r?\n )?`;

/**
 * A token of one or more characters matching the character class `cls`
 * (written without brackets), with optional folds between them.
 *
 * @param {string} first class of the first character
 * @param {string} [rest] class of the other characters (default: `first`)
 */
function foldedRun(first, rest = first) {
  return `[${first}](${FOLD_IN}[${rest}])*`;
}

// Regex sources of tokens that are shared by several rules.
const IDENTIFIER = foldedRun('A-Za-z', 'A-Za-z0-9_-');
const DIGITS = foldedRun('0-9');
const NUMERIC_OID = `${DIGITS}(${FOLD_IN}\\.${FOLD_IN}${DIGITS})*`;

/**
 * Escape the regex metacharacters of a single character.
 *
 * @param {string} c
 */
function escapeChar(c) {
  return c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Build a case-insensitive keyword. ABNF string literals (as used in RFC 2849)
 * are case-insensitive, so `DN:`, `changeType:` etc. are accepted.
 *
 * @param {string} word
 */
function keyword(word) {
  const pattern = word
    .split('')
    .map((c) => (/[a-z]/i.test(c) ? `[${c.toLowerCase()}${c.toUpperCase()}]` : escapeChar(c)))
    .join(FOLD_IN);
  return alias(new RegExp(pattern), word);
}

/**
 * A punctuation token of several characters, which may be folded.
 *
 * @param {string} text
 */
function punctuation(text) {
  return alias(
    new RegExp(text.split('').map(escapeChar).join(FOLD_IN)),
    text,
  );
}

// Attributes whose values are RFC 4512 schema definitions: the subschema
// attributes of RFC 4512 and their OpenLDAP cn=config counterparts.
const SCHEMA_ATTRIBUTES = [
  'attributeTypes',
  'objectClasses',
  'ldapSyntaxes',
  'matchingRules',
  'matchingRuleUse',
  'dITContentRules',
  'dITStructureRules',
  'nameForms',
  'olcAttributeTypes',
  'olcObjectClasses',
  'olcLdapSyntaxes',
  'olcDitContentRules',
];

// OpenLDAP `.schema` file directives that take a schema definition.
const SCHEMA_DIRECTIVES = [
  'attributetype',
  'objectclass',
  'ldapsyntax',
  'ditcontentrule',
];

// Schema definition keywords followed by a list of OIDs.
const OIDS_KEYWORDS = ['SUP', 'MUST', 'MAY', 'APPLIES', 'AUX', 'NOT'];
// Schema definition keywords followed by a single OID.
const OID_KEYWORDS = ['EQUALITY', 'ORDERING', 'SUBSTR', 'FORM', 'OC'];
// Schema definition keywords without a value.
const FLAG_KEYWORDS = [
  'OBSOLETE',
  'SINGLE-VALUE',
  'COLLECTIVE',
  'NO-USER-MODIFICATION',
  'ABSTRACT',
  'STRUCTURAL',
  'AUXILIARY',
];

/**
 * A sequence of `rule` separated by `separator`.
 *
 * @param {RuleOrLiteral} rule
 * @param {RuleOrLiteral} separator
 */
function sepBy1(rule, separator) {
  return seq(rule, repeat(seq(separator, rule)));
}

export default grammar({
  name: 'ldif',

  externals: ($) => [
    $._eol,
    $._blank_line,
    $.comment,
    $._continuation,
    // Never produced; only used to detect error recovery in the scanner.
    $._error_sentinel,
  ],

  extras: ($) => [/[ \t]/, FOLD, $.comment, $._continuation],

  word: ($) => $._identifier,

  rules: {
    // ldif-file = ldif-content / ldif-changes
    //
    // Content records and change records may be mixed: real world files do
    // this, and it keeps the grammar error tolerant.
    //
    // A file is either LDIF or an OpenLDAP `.schema` file. Keeping the two
    // apart means that `objectclass` is a keyword only in `.schema` files and
    // stays an attribute name in LDIF.
    source_file: ($) =>
      seq(repeat($._blank_line), optional(choice($._ldif, $._schema_file))),

    _ldif: ($) =>
      seq(
        choice($.version_spec, $._record),
        repeat(choice($._record, $._blank_line)),
      ),

    _record: ($) => choice($.content_record, $.change_record),

    // version-spec = "version:" FILL version-number
    version_spec: ($) =>
      seq(keyword('version'), ':', field('version', $.version_number), $._eol),

    version_number: (_) => new RegExp(DIGITS),

    // ldif-attrval-record = dn-spec SEP 1*attrval-spec
    content_record: ($) => seq($.dn_spec, repeat1($.attrval_spec)),

    // ldif-change-record = dn-spec SEP *control changerecord
    change_record: ($) =>
      seq(
        $.dn_spec,
        repeat($.control),
        field(
          'change',
          choice($.change_add, $.change_delete, $.change_modify, $.change_moddn),
        ),
      ),

    // dn-spec = "dn:" (FILL distinguishedName /
    //                  ":" FILL base64-distinguishedName)
    dn_spec: ($) =>
      seq(
        keyword('dn'),
        choice(
          seq(':', optional(field('dn', $.distinguished_name))),
          seq(punctuation('::'), optional(field('dn', $.base64_string))),
        ),
        $._eol,
      ),

    // control = "control:" FILL ldap-oid 0*1(1*SPACE ("true" / "false"))
    //           0*1(value-spec) SEP
    control: ($) =>
      seq(
        keyword('control'),
        ':',
        field('type', $.oid),
        optional(field('criticality', $.criticality)),
        optional($._value_spec),
        $._eol,
      ),

    criticality: (_) => choice(keyword('true'), keyword('false')),

    // attrval-spec = AttributeDescription value-spec SEP
    //
    // The values of schema attributes (`attributeTypes`, `objectClasses`, ...)
    // are parsed as schema definitions.
    attrval_spec: ($) =>
      choice(
        seq(field('attribute', $.attribute_description), $._value_spec, $._eol),
        seq(
          field(
            'attribute',
            alias($._schema_attribute_description, $.attribute_description),
          ),
          $._schema_value_spec,
          $._eol,
        ),
      ),

    _schema_attribute_description: ($) =>
      seq(
        field('type', alias($._schema_attribute_name, $.attribute_type)),
        repeat(seq(';', $.option)),
      ),

    _schema_attribute_name: (_) => choice(...SCHEMA_ATTRIBUTES.map(keyword)),

    _schema_value_spec: ($) =>
      choice(
        seq(
          ':',
          optional(
            choice(
              seq(
                optional(field('index', $.ordered_index)),
                field('value', $.schema_definition),
              ),
              // Anything that is not a definition is kept as a plain value.
              field('value', alias($._non_schema_value, $.value)),
            ),
          ),
        ),
        seq(punctuation('::'), optional(field('value', $.base64_string))),
        seq(punctuation(':<'), field('value', $.url)),
      ),

    _non_schema_value: (_) => /[^\r\n \t({]([^\r\n]|\r?\n )*/,

    // OpenLDAP X-ORDERED index: `olcAttributeTypes: {0}( ... )`
    ordered_index: (_) =>
      new RegExp(`\\{${FOLD_IN}${DIGITS}${FOLD_IN}\\}`),

    // value-spec = ":" (FILL 0*1(SAFE-STRING) /
    //                   ":" FILL (BASE64-STRING) /
    //                   "<" FILL url)
    _value_spec: ($) =>
      choice(
        seq(':', optional(field('value', $.value))),
        seq(punctuation('::'), optional(field('value', $.base64_string))),
        seq(punctuation(':<'), field('value', $.url)),
      ),

    // changerecord = "changetype:" FILL
    //                (change-add / change-delete / change-modify / change-moddn)

    // change-add = "add" SEP 1*attrval-spec
    change_add: ($) =>
      seq(
        keyword('changetype'),
        ':',
        keyword('add'),
        $._eol,
        repeat1($.attrval_spec),
      ),

    // change-delete = "delete" SEP
    change_delete: ($) =>
      seq(keyword('changetype'), ':', keyword('delete'), $._eol),

    // change-moddn = ("modrdn" / "moddn") SEP
    //                "newrdn:" (FILL rdn / ":" FILL base64-rdn) SEP
    //                "deleteoldrdn:" FILL ("0" / "1") SEP
    //                0*1("newsuperior:" (FILL distinguishedName /
    //                    ":" FILL base64-distinguishedName) SEP)
    change_moddn: ($) =>
      seq(
        keyword('changetype'),
        ':',
        choice(keyword('modrdn'), keyword('moddn')),
        $._eol,
        $.newrdn,
        $.deleteoldrdn,
        optional($.newsuperior),
      ),

    newrdn: ($) =>
      seq(
        keyword('newrdn'),
        choice(
          seq(':', field('rdn', $.relative_distinguished_name)),
          seq(punctuation('::'), field('rdn', $.base64_string)),
        ),
        $._eol,
      ),

    deleteoldrdn: ($) =>
      seq(keyword('deleteoldrdn'), ':', field('value', $.boolean_flag), $._eol),

    boolean_flag: (_) => choice('0', '1'),

    newsuperior: ($) =>
      seq(
        keyword('newsuperior'),
        choice(
          seq(':', optional(field('dn', $.distinguished_name))),
          seq(punctuation('::'), optional(field('dn', $.base64_string))),
        ),
        $._eol,
      ),

    // change-modify = "modify" SEP *mod-spec
    //
    // The `-` line that terminates the last mod-spec of a record may be
    // omitted, as accepted by common tools such as OpenLDAP's ldapmodify.
    change_modify: ($) =>
      seq(
        keyword('changetype'),
        ':',
        keyword('modify'),
        $._eol,
        repeat($.mod_spec),
        optional(alias($._mod_spec_body, $.mod_spec)),
      ),

    // mod-spec = ("add:" / "delete:" / "replace:") FILL AttributeDescription SEP
    //            *attrval-spec
    //            "-" SEP
    //
    // `increment:` comes from RFC 4525.
    mod_spec: ($) => seq($._mod_spec_body, '-', $._eol),

    _mod_spec_body: ($) =>
      seq(
        field(
          'operation',
          choice(
            keyword('add'),
            keyword('delete'),
            keyword('replace'),
            keyword('increment'),
          ),
        ),
        ':',
        field('attribute', $.attribute_description),
        $._eol,
        repeat($.attrval_spec),
      ),

    // AttributeDescription = AttributeType [";" options]
    attribute_description: ($) =>
      seq(field('type', $.attribute_type), repeat(seq(';', $.option))),

    // AttributeType = ldap-oid / (ALPHA *(attr-type-chars))
    //
    // Underscores are not allowed by the RFC but are used by some servers.
    attribute_type: ($) => choice($._identifier, $._numeric_oid),

    // The word token: keywords are recognised by matching it.
    _identifier: (_) => new RegExp(IDENTIFIER),

    _numeric_oid: (_) => new RegExp(NUMERIC_OID),

    // option = 1*opt-char
    option: (_) => new RegExp(foldedRun('A-Za-z0-9_-')),

    // ldap-oid = 1*DIGIT 0*1("." 1*DIGIT)  (in practice: any dotted OID)
    oid: ($) => $._numeric_oid,

    // ---------------------------------------------------------------------
    // Distinguished names (RFC 4514, with the RFC 2253 `;` separator)
    // ---------------------------------------------------------------------

    distinguished_name: ($) =>
      sepBy1($.relative_distinguished_name, choice(',', ';')),

    relative_distinguished_name: ($) =>
      sepBy1($.attribute_type_and_value, '+'),

    attribute_type_and_value: ($) =>
      seq(
        field('type', $.attribute_type),
        '=',
        optional(field('value', $.attribute_value)),
      ),

    attribute_value: ($) =>
      choice(
        $.hex_string,
        $.quoted_string,
        seq(
          choice($._dn_chars_start, $.escape_sequence),
          repeat(choice($._dn_chars, $.escape_sequence)),
        ),
      ),

    // A value can not start with `#` (that is a hex string) or `"`.
    _dn_chars_start: (_) => /([^,;+\\"#\r\n \t]|\r?\n )([^,;+\\"\r\n]|\r?\n )*/,
    _dn_chars: (_) => /([^,;+\\"\r\n]|\r?\n )+/,

    // pair = ESC ( ESC / special / hexpair )
    escape_sequence: (_) =>
      new RegExp(
        `\\\\${FOLD_IN}([0-9a-fA-F]${FOLD_IN}[0-9a-fA-F]|[^\\r\\n])`,
      ),

    // hexstring = SHARP 1*hexpair
    hex_string: (_) =>
      new RegExp(`#(${FOLD_IN}[0-9a-fA-F]${FOLD_IN}[0-9a-fA-F])+`),

    // Legacy RFC 1779 / RFC 2253 quoted value.
    quoted_string: (_) => /"([^"\\\r\n]|\\[^\r\n]|\r?\n )*"/,

    // ---------------------------------------------------------------------
    // Values
    // ---------------------------------------------------------------------

    // SAFE-STRING, possibly folded over several lines.
    value: (_) => /[^\r\n \t]([^\r\n]|\r?\n )*/,

    // BASE64-STRING, possibly folded over several lines.
    base64_string: (_) => /[A-Za-z0-9+\/=]+(\r?\n [A-Za-z0-9+\/=]*)*/,

    // url = <a Uniform Resource Locator, as defined in RFC 3986>
    url: (_) => /[^\r\n \t]([^\r\n]|\r?\n )*/,

    // ---------------------------------------------------------------------
    // Schema definitions (RFC 4512, section 4.1)
    // ---------------------------------------------------------------------

    // AttributeTypeDescription = LPAREN WSP numericoid [ SP "NAME" SP qdescrs ]
    //   [ SP "DESC" SP qdstring ] ... extensions WSP RPAREN
    //
    // One rule covers all kinds of definition (attribute types, object
    // classes, syntaxes, matching rules, matching rule uses, DIT content
    // rules, DIT structure rules and name forms). Which elements a kind
    // allows is not checked.
    schema_definition: ($) =>
      seq(
        '(',
        field('oid', $._schema_oid),
        repeat($.schema_element),
        ')',
      ),

    schema_element: ($) =>
      choice(
        // NAME qdescrs
        seq(field('keyword', keyword('NAME')), field('value', $._qdstrings)),
        // DESC qdstring
        seq(field('keyword', keyword('DESC')), field('value', $.qdstring)),
        // SUP / MUST / MAY / APPLIES / AUX / NOT oids
        seq(
          field('keyword', choice(...OIDS_KEYWORDS.map(keyword))),
          field('value', $._oids),
        ),
        // EQUALITY / ORDERING / SUBSTR / FORM oid
        seq(
          field('keyword', choice(...OID_KEYWORDS.map(keyword))),
          field('value', $._schema_oid),
        ),
        // SYNTAX noidlen
        seq(
          field('keyword', keyword('SYNTAX')),
          field('value', $._schema_oid),
          optional(seq('{', field('length', $.syntax_length), '}')),
        ),
        // USAGE usage
        seq(
          field('keyword', keyword('USAGE')),
          field('value', alias($._identifier, $.usage)),
        ),
        // OBSOLETE, SINGLE-VALUE, ABSTRACT, ...
        field('keyword', choice(...FLAG_KEYWORDS.map(keyword))),
        // extension = SP xstring SP qdstrings, e.g. X-ORIGIN 'RFC 4519'
        seq(field('keyword', $.extension_name), field('value', $._qdstrings)),
      ),

    // xstring = "X" HYPHEN 1*( ALPHA / HYPHEN / USCORE )
    //
    // The precedence makes `X-ORIGIN` an extension name rather than a word.
    extension_name: (_) =>
      token(prec(1, new RegExp(`[xX]${FOLD_IN}-${FOLD_IN}${foldedRun('A-Za-z_-')}`))),

    // oid = descr / numericoid, plus OpenLDAP OID macros (`OLcfgAt:1.2`).
    _schema_oid: ($) =>
      choice($.oid, alias($._identifier, $.descr), $.oid_macro),

    oid_macro: (_) =>
      new RegExp(`${IDENTIFIER}${FOLD_IN}:${FOLD_IN}${NUMERIC_OID}`),

    // oids = oid / ( LPAREN WSP oidlist WSP RPAREN )
    // oidlist = oid *( WSP DOLLAR WSP oid )
    //
    // `$` is optional, so that rule ID lists (`SUP ( 1 2 )`) are accepted.
    _oids: ($) => choice($._schema_oid, $.oid_list),

    oid_list: ($) =>
      seq(
        '(',
        optional(seq($._schema_oid, repeat(seq(optional('$'), $._schema_oid)))),
        ')',
      ),

    // qdescrs = qdescr / ( LPAREN WSP qdescrlist WSP RPAREN )
    _qdstrings: ($) => choice($.qdstring, $.qdstring_list),

    qdstring_list: ($) => seq('(', repeat($.qdstring), ')'),

    // qdstring = SQUOTE dstring SQUOTE
    qdstring: (_) => /'([^'\\\r\n]|\\[^\r\n]|\r?\n )*'/,

    syntax_length: (_) => new RegExp(DIGITS),

    // ---------------------------------------------------------------------
    // OpenLDAP .schema files (slapd.conf schema directives)
    // ---------------------------------------------------------------------

    _schema_file: ($) =>
      seq(
        $._schema_statement,
        repeat(choice($._schema_statement, $._blank_line)),
      ),

    _schema_statement: ($) =>
      choice($.schema_directive, $.object_identifier_macro),

    // attributetype ( ... ), objectclass ( ... ), ...
    schema_directive: ($) =>
      seq(
        field('kind', choice(...SCHEMA_DIRECTIVES.map(keyword))),
        field('definition', $.schema_definition),
        $._eol,
      ),

    // objectidentifier <name> <oid>
    object_identifier_macro: ($) =>
      seq(
        keyword('objectidentifier'),
        field('name', alias($._identifier, $.descr)),
        field('oid', choice($.oid, $.oid_macro)),
        $._eol,
      ),
  },
});

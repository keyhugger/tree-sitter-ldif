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
 *
 * LDIF is line oriented, so newlines are significant. Line handling is done
 * by the external scanner in `src/scanner.c`:
 *
 *   - `_eol`         the end of a logical line (a line break that is NOT
 *                    followed by a single space, or the end of the file);
 *   - `_blank_line`  an empty (or whitespace only) line, which separates
 *                    records;
 *   - `comment`      a line starting with `#` in column 0, including its
 *                    folded continuation lines and its line break.
 *
 * Folded lines (a line break followed by one space) are treated as
 * whitespace between tokens and are also accepted inside values.
 */

/// <reference types="tree-sitter-cli/dsl" />
// @ts-check

// A line break followed by one space: RFC 2849 line folding.
const FOLD = /\r?\n /;

/**
 * Build a case-insensitive keyword. ABNF string literals (as used in RFC 2849)
 * are case-insensitive, so `DN:`, `changeType:` etc. are accepted.
 *
 * @param {string} word
 */
function keyword(word) {
  const pattern = word
    .split('')
    .map((c) => (/[a-z]/i.test(c) ? `[${c.toLowerCase()}${c.toUpperCase()}]` : c))
    .join('');
  return alias(new RegExp(pattern), word);
}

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
    // Never produced; only used to detect error recovery in the scanner.
    $._error_sentinel,
  ],

  extras: ($) => [/[ \t]/, FOLD, $.comment],

  word: ($) => $.attribute_type,

  rules: {
    // ldif-file = ldif-content / ldif-changes
    //
    // Content records and change records may be mixed: real world files do
    // this, and it keeps the grammar error tolerant.
    source_file: ($) =>
      seq(
        optional($.version_spec),
        repeat(choice($.content_record, $.change_record, $._blank_line)),
      ),

    // version-spec = "version:" FILL version-number
    version_spec: ($) =>
      seq(keyword('version'), ':', field('version', $.version_number), $._eol),

    version_number: (_) => /\d+/,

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
          seq('::', optional(field('dn', $.base64_string))),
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
    attrval_spec: ($) =>
      seq(field('attribute', $.attribute_description), $._value_spec, $._eol),

    // value-spec = ":" (FILL 0*1(SAFE-STRING) /
    //                   ":" FILL (BASE64-STRING) /
    //                   "<" FILL url)
    _value_spec: ($) =>
      choice(
        seq(':', optional(field('value', $.value))),
        seq('::', optional(field('value', $.base64_string))),
        seq(':<', field('value', $.url)),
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
          seq('::', field('rdn', $.base64_string)),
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
          seq('::', optional(field('dn', $.base64_string))),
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
    attribute_type: (_) =>
      token(choice(/[A-Za-z][A-Za-z0-9_-]*/, /\d+(\.\d+)*/)),

    // option = 1*opt-char
    option: (_) => /[A-Za-z0-9_-]+/,

    // ldap-oid = 1*DIGIT 0*1("." 1*DIGIT)  (in practice: any dotted OID)
    oid: (_) => /\d+(\.\d+)*/,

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
    escape_sequence: (_) => token(seq('\\', choice(/[0-9a-fA-F]{2}/, /[^\r\n]/))),

    // hexstring = SHARP 1*hexpair
    hex_string: (_) => /#([0-9a-fA-F]{2})+/,

    // Legacy RFC 1779 / RFC 2253 quoted value.
    quoted_string: (_) => /"([^"\\\r\n]|\\[^\r\n])*"/,

    // ---------------------------------------------------------------------
    // Values
    // ---------------------------------------------------------------------

    // SAFE-STRING, possibly folded over several lines.
    value: (_) => /[^\r\n \t]([^\r\n]|\r?\n )*/,

    // BASE64-STRING, possibly folded over several lines.
    base64_string: (_) => /[A-Za-z0-9+\/=]+(\r?\n [A-Za-z0-9+\/=]*)*/,

    // url = <a Uniform Resource Locator, as defined in RFC 3986>
    url: (_) => /[^\r\n \t]([^\r\n]|\r?\n )*/,
  },
});

; Comments
(comment) @comment

; Keywords
[
  "version"
  "dn"
  "control"
  "changetype"
  "newrdn"
  "deleteoldrdn"
  "newsuperior"
] @keyword

; Change types (`changetype: add`, ...)
(change_add
  "add" @keyword.operator)

(change_delete
  "delete" @keyword.operator)

(change_modify
  "modify" @keyword.operator)

(change_moddn
  [
    "modrdn"
    "moddn"
  ] @keyword.operator)

; Modify operations (`add: attr`, `replace: attr`, ...)
(mod_spec
  operation: _ @keyword.operator)

; Attribute names
(attribute_description
  type: (attribute_type) @property)

(option) @attribute

; Distinguished names
(attribute_type_and_value
  type: (attribute_type) @variable.member)

(attribute_value) @string.special

(escape_sequence) @string.escape

(hex_string) @number

(quoted_string) @string

; Values
(value) @string

(base64_string) @string.special

(url) @string.special.url

(version_number) @number

(oid) @number

[
  (criticality)
  (boolean_flag)
] @boolean

; Punctuation
[
  ":"
  "::"
  ":<"
] @punctuation.delimiter

[
  ","
  ";"
  "+"
] @punctuation.delimiter

"=" @operator

"-" @punctuation.special

; Schema definitions (RFC 4512) and OpenLDAP .schema files
[
  "attributetype"
  "objectclass"
  "ldapsyntax"
  "ditcontentrule"
  "objectidentifier"
] @keyword

[
  "NAME"
  "DESC"
  "OBSOLETE"
  "SUP"
  "EQUALITY"
  "ORDERING"
  "SUBSTR"
  "SYNTAX"
  "SINGLE-VALUE"
  "COLLECTIVE"
  "NO-USER-MODIFICATION"
  "USAGE"
  "ABSTRACT"
  "STRUCTURAL"
  "AUXILIARY"
  "MUST"
  "MAY"
  "APPLIES"
  "AUX"
  "NOT"
  "FORM"
  "OC"
] @keyword

(extension_name) @attribute

(descr) @type

(oid_macro) @constant

(usage) @constant.builtin

(qdstring) @string

[
  (syntax_length)
  (ordered_index)
] @number

[
  "("
  ")"
  "{"
  "}"
] @punctuation.bracket

"$" @punctuation.delimiter

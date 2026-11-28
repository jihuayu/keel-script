#!/usr/bin/env python3
"""Generate strict Unicode 16 alias tables and simple-case-fold groups."""

from __future__ import annotations

import argparse
from collections import defaultdict
from pathlib import Path


UNICODE_VERSION = "16.0.0"
STRING_PROPERTIES = (
    "Basic_Emoji",
    "Emoji_Keycap_Sequence",
    "RGI_Emoji_Modifier_Sequence",
    "RGI_Emoji_Flag_Sequence",
    "RGI_Emoji_Tag_Sequence",
    "RGI_Emoji_ZWJ_Sequence",
    "RGI_Emoji",
)
EXTRA_BINARY_PROPERTIES = ("ASCII", "Any", "Assigned")
EXCLUDED_SCRIPT_VALUES = {"Katakana_Or_Hiragana"}
ECMASCRIPT_BINARY_ALIASES = (
    "ASCII",
    "ASCII_Hex_Digit",
    "AHex",
    "Alphabetic",
    "Alpha",
    "Any",
    "Assigned",
    "Bidi_Control",
    "Bidi_C",
    "Bidi_Mirrored",
    "Bidi_M",
    "Case_Ignorable",
    "CI",
    "Cased",
    "Changes_When_Casefolded",
    "CWCF",
    "Changes_When_Casemapped",
    "CWCM",
    "Changes_When_Lowercased",
    "CWL",
    "Changes_When_NFKC_Casefolded",
    "CWKCF",
    "Changes_When_Titlecased",
    "CWT",
    "Changes_When_Uppercased",
    "CWU",
    "Dash",
    "Default_Ignorable_Code_Point",
    "DI",
    "Deprecated",
    "Dep",
    "Diacritic",
    "Dia",
    "Emoji",
    "Emoji_Component",
    "EComp",
    "Emoji_Modifier",
    "EMod",
    "Emoji_Modifier_Base",
    "EBase",
    "Emoji_Presentation",
    "EPres",
    "Extended_Pictographic",
    "ExtPict",
    "Extender",
    "Ext",
    "Grapheme_Base",
    "Gr_Base",
    "Grapheme_Extend",
    "Gr_Ext",
    "Hex_Digit",
    "Hex",
    "IDS_Binary_Operator",
    "IDSB",
    "IDS_Trinary_Operator",
    "IDST",
    "ID_Continue",
    "IDC",
    "ID_Start",
    "IDS",
    "Ideographic",
    "Ideo",
    "Join_Control",
    "Join_C",
    "Logical_Order_Exception",
    "LOE",
    "Lowercase",
    "Lower",
    "Math",
    "Noncharacter_Code_Point",
    "NChar",
    "Pattern_Syntax",
    "Pat_Syn",
    "Pattern_White_Space",
    "Pat_WS",
    "Quotation_Mark",
    "QMark",
    "Radical",
    "Regional_Indicator",
    "RI",
    "Sentence_Terminal",
    "STerm",
    "Soft_Dotted",
    "SD",
    "Terminal_Punctuation",
    "Term",
    "Unified_Ideograph",
    "UIdeo",
    "Uppercase",
    "Upper",
    "Variation_Selector",
    "VS",
    "WSpace",
    "White_Space",
    "space",
    "XID_Continue",
    "XIDC",
    "XID_Start",
    "XIDS",
)


def _fields(path: Path):
    for line in path.read_text(encoding="utf-8").splitlines():
        payload = line.split("#", 1)[0].strip()
        if payload:
            yield [field.strip() for field in payload.split(";")]


def _binary_aliases(ucd_dir: Path) -> dict[str, set[str]]:
    aliases: dict[str, set[str]] = {}
    in_binary = False
    for line in (ucd_dir / "PropertyAliases.txt").read_text(encoding="utf-8").splitlines():
        stripped = line.strip()
        if stripped.startswith("# Binary Properties"):
            in_binary = True
            continue
        if in_binary and stripped.startswith("# Total:"):
            in_binary = False
            continue
        if not in_binary or not stripped or stripped.startswith("#"):
            continue
        fields = [field.strip() for field in stripped.split("#", 1)[0].split(";")]
        if not fields or not fields[0]:
            continue
        canonical = fields[1] if len(fields) > 1 else fields[0]
        aliases.setdefault(canonical, set()).update(field for field in fields if field)
    for name in EXTRA_BINARY_PROPERTIES:
        aliases.setdefault(name, set()).add(name)
    allowed = set(ECMASCRIPT_BINARY_ALIASES)
    filtered: dict[str, set[str]] = {}
    for canonical, values in aliases.items():
        accepted = values & allowed
        if accepted:
            filtered[canonical] = accepted
    missing = allowed - {
        alias for values in filtered.values() for alias in values
    }
    if missing:
        raise ValueError(f"missing Unicode binary aliases: {sorted(missing)!r}")
    return filtered


def _gc_aliases(ucd_dir: Path) -> dict[str, set[str]]:
    aliases: dict[str, set[str]] = {}
    for fields in _fields(ucd_dir / "PropertyValueAliases.txt"):
        if fields[0] != "gc" or len(fields) < 2:
            continue
        canonical = fields[1]
        aliases.setdefault(canonical, set()).update(field for field in fields[1:] if field)
    return aliases


def _script_aliases(ucd_dir: Path) -> dict[str, set[str]]:
    aliases: dict[str, set[str]] = {}
    for fields in _fields(ucd_dir / "PropertyValueAliases.txt"):
        if fields[0] != "sc" or len(fields) < 3:
            continue
        canonical = fields[2]
        if canonical in EXCLUDED_SCRIPT_VALUES:
            continue
        aliases.setdefault(canonical, set()).update(field for field in fields[1:] if field)
    return aliases


def _case_groups(case_folding: Path) -> list[list[int]]:
    parent: dict[int, int] = {}

    def find(value: int) -> int:
        parent.setdefault(value, value)
        root = value
        while parent[root] != root:
            root = parent[root]
        while parent[value] != value:
            next_value = parent[value]
            parent[value] = root
            value = next_value
        return root

    def union(left: int, right: int) -> None:
        left_root = find(left)
        right_root = find(right)
        if left_root != right_root:
            parent[right_root] = left_root

    for line in case_folding.read_text(encoding="utf-8").splitlines():
        payload = line.split("#", 1)[0].strip()
        if not payload:
            continue
        fields = [field.strip() for field in payload.split(";")]
        if len(fields) < 3 or fields[1] not in {"C", "S"}:
            continue
        source = int(fields[0], 16)
        target = int(fields[2], 16)
        if source != target:
            union(source, target)

    groups: dict[int, set[int]] = defaultdict(set)
    for value in parent:
        groups[find(value)].add(value)
    return [sorted(values) for values in groups.values() if len(values) > 1]


def _emit_aliases(ucd_dir: Path) -> str:
    binary = _binary_aliases(ucd_dir)
    gc = _gc_aliases(ucd_dir)
    scripts = _script_aliases(ucd_dir)

    lines = [
        "//! Generated strict Unicode 16.0.0 property aliases. Do not edit.",
        "",
        "package regexp.property_escape",
        "",
        f'pub const PROPERTY_UNICODE_VERSION: String = "{UNICODE_VERSION}"',
        "",
        "pub fn canonical_property_alias(name: String) -> Option[String] {",
    ]
    for canonical in sorted(binary):
        for alias in sorted(binary[canonical]):
            lines.append(f'    if name == "{alias}" {{ return Some("{canonical}") }}')
    for selector, canonical in (
        ("General_Category", "General_Category"),
        ("gc", "General_Category"),
        ("Script", "Script"),
        ("sc", "Script"),
        ("Script_Extensions", "Script_Extensions"),
        ("scx", "Script_Extensions"),
    ):
        lines.append(f'    if name == "{selector}" {{ return Some("{canonical}") }}')
    for canonical in STRING_PROPERTIES:
        lines.append(f'    if name == "{canonical}" {{ return Some("{canonical}") }}')
    lines.extend(["    return None", "}", ""])

    lines.append("pub fn canonical_general_category(value: String) -> Option[String] {")
    for canonical in sorted(gc):
        for alias in sorted(gc[canonical]):
            lines.append(f'    if value == "{alias}" {{ return Some("{canonical}") }}')
    lines.extend(["    return None", "}", ""])

    lines.append("pub fn canonical_script(value: String) -> Option[String] {")
    for canonical in sorted(scripts):
        for alias in sorted(scripts[canonical]):
            lines.append(f'    if value == "{alias}" {{ return Some("{canonical}") }}')
    lines.extend(["    return None", "}", ""])

    lines.append("pub fn canonical_binary_property(name: String) -> Option[String] {")
    for canonical in sorted(binary):
        for alias in sorted(binary[canonical]):
            lines.append(f'    if name == "{alias}" {{ return Some("{canonical}") }}')
    lines.extend(["    return None", "}", ""])

    lines.append("pub fn canonical_string_property(name: String) -> Option[String] {")
    for canonical in STRING_PROPERTIES:
        lines.append(f'    if name == "{canonical}" {{ return Some("{canonical}") }}')
    lines.extend(["    return None", "}", ""])

    return "\n".join(lines)


def _emit_case_groups(groups: list[list[int]]) -> str:
    groups = sorted(groups, key=lambda values: values[0])
    lines = [
        "//! Generated Unicode 16.0.0 simple-case-fold equivalence groups. Do not edit.",
        "",
        "package regexp.property_escape",
        "",
        f"const CASE_GROUP_COUNT: i64 = {len(groups)}",
        "",
        f"const CASE_GROUPS: [{len(groups)}][5] i32 = comptime [",
    ]
    for group in groups:
        if len(group) > 4:
            raise ValueError(f"case-fold group has too many members: {group!r}")
        row = [len(group), *group, *([0] * (4 - len(group)))]
        lines.append("    [" + ", ".join(str(value) for value in row) + "],")
    lines.extend(["]", ""])
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ucd-dir", required=True, type=Path)
    parser.add_argument("--case-folding", required=True, type=Path)
    parser.add_argument("--out-dir", required=True, type=Path)
    args = parser.parse_args()

    args.out_dir.mkdir(parents=True, exist_ok=True)
    (args.out_dir / "aliases.keel").write_text(_emit_aliases(args.ucd_dir), encoding="utf-8")
    (args.out_dir / "case_fold_data.keel").write_text(
        _emit_case_groups(_case_groups(args.case_folding)),
        encoding="utf-8",
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

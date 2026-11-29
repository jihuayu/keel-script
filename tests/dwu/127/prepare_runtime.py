#!/usr/bin/env python3
"""Prepare the legacy runtime for the isolated Keel DWU-127 project.

The runtime sources are legacy multi-file Kovar packages. Keel treats each
source file as an independently namespaced module, so the runner folds each
legacy package into one file. Keel also rejects overlapping public type names
from unrelated packages in one compilation graph; the verifier copy is
namespace-renamed so its checked-value model can coexist with x.script.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path


DECLARATION = re.compile(
    r"(?:pub\s+)?(?:@[^\s]+\s+)*(?:struct|enum|trait|type|const|fn)\s+"
    r"([A-Za-z_][A-Za-z0-9_]*)"
)


def split_imports(path: Path) -> tuple[list[str], list[str]]:
    imports: list[str] = []
    body: list[str] = []
    lines = path.read_text().splitlines()
    index = 0
    while index < len(lines):
        line = lines[index]
        if line.startswith("package "):
            index += 1
            continue
        if line.startswith("import "):
            statement = [line]
            depth = line.count("{") - line.count("}")
            index += 1
            while index < len(lines) and depth > 0:
                statement.append(lines[index])
                depth += lines[index].count("{") - lines[index].count("}")
                index += 1
            text = "\n".join(statement)
            module = re.match(r"import\s+([A-Za-z_][A-Za-z0-9_.]*)", text)
            if module and "." not in module.group(1) and module.group(1) != "std":
                continue
            imports.append(text)
            continue
        body.append(line)
        index += 1
    return imports, body


def combine(files: list[Path], package: str, output: Path) -> None:
    imports: list[str] = []
    seen: set[str] = set()
    body: list[str] = []
    for path in files:
        file_imports, file_body = split_imports(path)
        if package == "x.script.ts" and path.name in {"ast.kova", "parser.kova"}:
            file_body = [
                rename_identifier(line, "PROP_METHOD", "PROP_METHOD_KIND")
                for line in file_body
            ]
        for statement in file_imports:
            key = statement.strip()
            if key not in seen:
                seen.add(key)
                imports.append(statement)
        body.append(f"\n// --- {path.name} ---")
        body.extend(file_body)
    output.parent.mkdir(parents=True, exist_ok=True)
    text = (
        f"package {package}\n\n" + "\n".join(imports) + "\n\n" + "\n".join(body) + "\n"
    )
    text = text.replace("kovar_", "keel_")
    output.write_text(text)


def rename_identifier(text: str, old: str, new: str) -> str:
    return re.sub(rf"\b{re.escape(old)}\b", new, text)


def declared_names(files: list[Path]) -> set[str]:
    names: set[str] = set()
    for path in files:
        for line in path.read_text().splitlines():
            match = DECLARATION.match(line)
            if match:
                names.add(match.group(1))
    return names


def rename_checked_packages(repository: Path, work: Path) -> None:
    runtime_files = list((repository / "x/script").glob("*.kova")) + list(
        (repository / "x/script/ts").glob("*.kova")
    )
    checked_files = list((repository / "src/bytecode/verifier").glob("*.kova")) + list(
        (repository / "src/bytecode/wire_format").glob("*.kova")
    )
    collisions = declared_names(runtime_files) & declared_names(checked_files)
    renames = {name: f"Checked{name}" for name in collisions}

    for source in (work / "src/bytecode/verifier").glob("*.keel"):
        text = source.read_text()
        for old, new in renames.items():
            text = rename_identifier(text, old, new)
        source.write_text(text)
    for source in (work / "src/bytecode/wire_format").glob("*.keel"):
        text = source.read_text()
        for old, new in renames.items():
            text = rename_identifier(text, old, new)
        source.write_text(text)

    for source in (work / "src/bytecode/precompile").glob("*.keel"):
        lines = source.read_text().splitlines()
        if source.name == "verifier_api.keel":
            text = source.read_text()
            for old, new in renames.items():
                text = rename_identifier(text, old, new)
            source.write_text(text)
            continue
        changed = False
        for index, line in enumerate(lines):
            if "bytecode.verifier.verifier" not in line:
                continue
            updated = line
            for old, new in renames.items():
                updated = rename_identifier(updated, old, new)
            if updated != line:
                lines[index] = updated
                changed = True
        if changed:
            source.write_text("\n".join(lines) + "\n")


def rename_precompile_collisions(work: Path) -> None:
    precompile_files = list((work / "src/bytecode/precompile").glob("*.keel"))
    checked_files = list((work / "src/bytecode/verifier").glob("*.keel")) + list(
        (work / "src/bytecode/wire_format").glob("*.keel")
    )
    runtime_files = list((work / "x/script").glob("*.keel")) + list(
        (work / "x/script/ts").glob("*.keel")
    )
    collisions = declared_names(precompile_files) & (
        declared_names(checked_files) | declared_names(runtime_files)
    )
    renames = {name: f"Precompile{name}" for name in collisions}
    for source in precompile_files + list((work / "tests").glob("*.keel")):
        text = source.read_text()
        for old, new in renames.items():
            text = rename_identifier(text, old, new)
        source.write_text(text)


def main() -> int:
    if len(sys.argv) != 3:
        print("usage: prepare_runtime.py <repository-root> <work-root>", file=sys.stderr)
        return 2
    repository = Path(sys.argv[1])
    work = Path(sys.argv[2])
    combine(
        sorted((repository / "x/script").glob("*.kova")),
        "x.script",
        work / "x/script/script.keel",
    )
    combine(
        sorted((repository / "x/script/ts").glob("*.kova")),
        "x.script.ts",
        work / "x/script/ts/ts.keel",
    )
    rename_checked_packages(repository, work)
    rename_precompile_collisions(work)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

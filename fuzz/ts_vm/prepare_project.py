#!/usr/bin/env python3
"""Prepare an isolated Keel project for the TypeScript VM fuzz harness."""

from __future__ import annotations

import re
import shutil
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


def copy_checked_sources(repository: Path, work: Path) -> None:
    for package in ("wire_format", "verifier", "precompile"):
        source_dir = repository / "src/bytecode" / package
        target_dir = work / "src/bytecode" / package
        target_dir.mkdir(parents=True, exist_ok=True)
        for source in sorted(source_dir.glob("*.kova")):
            shutil.copyfile(source, target_dir / f"{source.stem}.keel")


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
        if source.name == "verifier_api.keel":
            text = source.read_text()
            for old, new in renames.items():
                text = rename_identifier(text, old, new)
            source.write_text(text)
            continue
        lines = source.read_text().splitlines()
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


def write_manifests(work: Path) -> None:
    (work / "keel.mod").write_text(
        """{
    name: "ts_vm_fuzz",
    version: "0.1.0",
    keel: "0.2.0",
    paths: ["src", "x", "tests", "keel.mod"],
    capabilities: [],
}
"""
    )
    (work / "kovar.mod").write_text(
        """{
    name: "ts_vm_fuzz",
    version: "0.1.0",
    kovar: "0.2.0",
    paths: ["src", "x", "tests", "kovar.mod"],
    capabilities: [],
}
"""
    )


def main() -> int:
    if len(sys.argv) != 3:
        print("usage: prepare_project.py <repository-root> <work-root>", file=sys.stderr)
        return 2
    repository = Path(sys.argv[1]).resolve()
    work = Path(sys.argv[2]).resolve()
    work.mkdir(parents=True, exist_ok=True)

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
    copy_checked_sources(repository, work)
    rename_checked_packages(repository, work)
    tests = work / "tests"
    tests.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(repository / "fuzz/ts_vm/worker.keel", tests / "worker.keel")
    rename_precompile_collisions(work)
    write_manifests(work)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""The Android rules on React Native's own text field, without a phone, an SDK or an app build.

Needs Python 3.11, JDK 21 and Maven 3.9 on PATH. Maven loads the libraries once.
"""

import json
import os
from pathlib import Path
import subprocess
import tempfile
from xml.etree import ElementTree
from zipfile import ZipFile

MODULE = Path(__file__).resolve().parents[1]
REACT_NATIVE = json.loads(
    (MODULE.parents[3] / "node_modules/react-native/package.json").read_text())["version"]

DEPENDENCIES = [
    "org.robolectric:robolectric:4.16.1",
    "org.robolectric:android-all:16-robolectric-13921718:jar",
    "junit:junit:4.13.2",
    "org.jetbrains.kotlin:kotlin-stdlib:2.2.0:jar",
    f"com.facebook.react:react-android:{REACT_NATIVE}:aar:release",
    "com.facebook.fresco:fbcore:3.7.0:aar",
    "com.facebook.infer.annotation:infer-annotation:0.18.0:jar",
    "androidx.appcompat:appcompat:1.7.0:aar",
    "androidx.appcompat:appcompat-resources:1.7.0:aar",
    "androidx.core:core:1.13.1:aar",
    "androidx.customview:customview:1.1.0:aar",
    "androidx.emoji2:emoji2:1.3.0:aar",
    "androidx.emoji2:emoji2-views-helper:1.3.0:aar",
    "androidx.collection:collection:1.1.0:jar",
    "androidx.annotation:annotation-jvm:1.8.0:jar",
]


def dependency(coordinate):
    group, name, version, *packaging = coordinate.split(":")
    options = "".join(f"<{tag}>{value}</{tag}>" for tag, value in zip(("type", "classifier"), packaging))
    # Maven cannot choose among an AAR's Android variants, so only the test tools bring their own libraries.
    if packaging:
        options += ("<exclusions><exclusion><groupId>*</groupId><artifactId>*</artifactId>"
                    "</exclusion></exclusions>")
    return (f"<dependency><groupId>{group}</groupId><artifactId>{name}</artifactId>"
            f"<version>{version}</version>{options}</dependency>")


def unpack(aar, libs):
    """Android's build makes each library's R class. The field only has to load, so any number will do."""
    with ZipFile(aar) as archive:
        (libs / f"{aar.stem}.jar").write_bytes(archive.read("classes.jar"))
        package = ElementTree.fromstring(archive.read("AndroidManifest.xml")).attrib["package"]
        symbols = {}
        for index, line in enumerate(archive.read("R.txt").decode().splitlines(), 1):
            kind, group, name, value = line.split(maxsplit=3)
            if value == "0x0":
                value = hex(0x7F010000 + index)
            symbols.setdefault(group, []).append(f"public static {kind} {name} = {value};")
    source = libs / package / "R.java"
    source.parent.mkdir()
    groups = (f"public static class {group} {{ {' '.join(fields)} }}" for group, fields in symbols.items())
    source.write_text(f"package {package}; public final class R {{ {' '.join(groups)} }}")
    return source


def check(root):
    def execute(*command):
        subprocess.run(command, cwd=root, check=True)

    (root / "pom.xml").write_text(f"""<project>
      <modelVersion>4.0.0</modelVersion>
      <groupId>werkflow</groupId><artifactId>text-insertion</artifactId><version>1</version>
      <repositories>
        <repository><id>google</id><url>https://dl.google.com/dl/android/maven2</url></repository>
      </repositories>
      <dependencies>{''.join(map(dependency, DEPENDENCIES))}</dependencies>
    </project>""")
    execute("mvn", "-B", "-ntp", "-q",
            "org.apache.maven.plugins:maven-dependency-plugin:3.8.1:copy-dependencies")
    libs = root / "target/dependency"
    resources = [unpack(aar, libs) for aar in libs.glob("*.aar")]
    classpath = os.pathsep.join(["classes", "target/dependency/*"])
    execute("javac", "-proc:none", "-cp", classpath, "-d", "classes", *resources,
            MODULE / "android/src/main/java/werkflow/insertion/FieldEdit.java",
            MODULE / "tests/FieldEditTest.java")
    execute("java", f"-Djava.io.tmpdir={root}", "-Drobolectric.usePreinstrumentedJars=false",
            "-Drobolectric.dependency.dir=target/dependency", "-cp", classpath,
            "org.junit.runner.JUnitCore", "werkflow.insertion.FieldEditTest")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="text-insertion-") as directory:
        check(Path(directory))

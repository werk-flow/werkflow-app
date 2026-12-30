"""Run with Python 3.11+, JDK 21 and Maven 3.9.9 on PATH. No Android SDK or app build."""

import hashlib
import os
from pathlib import Path
import subprocess
import tempfile
from xml.etree import ElementTree
from zipfile import ZipFile


def dependency(coordinate):
    group, name, version, *packaging = coordinate.split(":")
    # Only Robolectric and JUnit need their dependency graphs. An AAR's Maven
    # metadata alone cannot select Gradle's Android variants.
    options = ""
    if packaging:
        options = f"<type>{packaging[0]}</type>"
        if len(packaging) == 2:
            options += f"<classifier>{packaging[1]}</classifier>"
        options += """<exclusions><exclusion><groupId>*</groupId>
          <artifactId>*</artifactId></exclusion></exclusions>"""
    return f"""<dependency><groupId>{group}</groupId><artifactId>{name}</artifactId>
      <version>{version}</version>{options}</dependency>"""


dependencies = [
    "org.robolectric:robolectric:4.16.1",
    "org.robolectric:android-all:16-robolectric-13921718:jar",
    "junit:junit:4.13.2",
    "org.jetbrains.kotlin:kotlin-stdlib:2.2.0:jar",
    "com.facebook.react:react-android:0.88.1:aar:release",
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


def unpack(aar, libs):
    # Compile resource symbols for class loading only. No theme or layout is under test.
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
        with source.open("w") as out:
            print(f"package {package}; public final class R {{", file=out)
            for group, fields in symbols.items():
                print("public static class", group, "{", *fields, "}", file=out)
            print("}", file=out)
        return source


def run(root):
    env = dict(os.environ, HOME=str(root), JAVA_TOOL_OPTIONS=(
        f"-XX:ActiveProcessorCount=1 -Xmx1g -Duser.home={root} -Djava.io.tmpdir={root}"
    ))

    def execute(*args):
        subprocess.run(args, cwd=root, env=env, check=True)

    (root / "pom.xml").write_text(f"""<project>
      <modelVersion>4.0.0</modelVersion>
      <groupId>werkflow</groupId><artifactId>range-probe</artifactId><version>1</version>
      <repositories>
        <repository><id>central</id><url>https://repo.maven.apache.org/maven2</url></repository>
        <repository><id>google</id><url>https://dl.google.com/dl/android/maven2</url></repository>
      </repositories>
      <dependencies>{''.join(map(dependency, dependencies))}</dependencies>
    </project>""")
    execute("mvn", "-B", "-ntp", "-T1", "-Dmaven.artifact.threads=1",
            "org.apache.maven.plugins:maven-dependency-plugin:3.8.1:copy-dependencies")
    libs = root / "target/dependency"
    with (libs / "react-android-0.88.1-release.aar").open("rb") as artifact:
        digest = hashlib.file_digest(artifact, "sha256").hexdigest()
        if digest != "74db2cd99de245e56b2779b581fc4586fef2fd630ce5940cacfe7eb8cfd42b2c":
            raise ValueError("Unexpected React Native release artifact")
    resources = [unpack(aar, libs) for aar in libs.glob("*.aar")]
    test = Path(__file__).resolve().with_name("RangeTest.java")
    classpath = "classes:target/dependency/*"
    execute("javac", "-proc:none", "-cp", classpath, "-d", "classes", *resources, test)
    execute("java", "-Drobolectric.usePreinstrumentedJars=false",
            "-Drobolectric.dependency.dir=target/dependency", "-cp", classpath,
            "org.junit.runner.JUnitCore", "werkflow.dictation.RangeTest")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="android-range-") as directory:
        run(Path(directory))

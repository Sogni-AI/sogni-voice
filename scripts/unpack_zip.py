"""Unpack an uploaded ZIP file: unpack_zip.py ARCHIVE DIRECTORY MAX_BYTES

Exits with 3 and prints the reason when it refuses an archive. A damaged one ends with
an ordinary error, because zipfile checks every file it reads.
"""

import os
import stat
import sys
import zipfile


def refuse(reason: str) -> None:
    print(reason)
    sys.exit(3)


def unpack(archive: str, directory: str, max_bytes: int) -> None:
    left = max_bytes
    with zipfile.ZipFile(archive) as source:
        for entry in source.infolist():
            if stat.S_ISLNK(entry.external_attr >> 16):
                refuse("symbolic links are not allowed")
            path = os.path.normpath(os.path.join(directory, entry.filename))
            if not path.startswith(os.path.join(directory, "")):
                raise ValueError(f"{entry.filename!r} leads out of the folder")
            if entry.is_dir():
                continue
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with source.open(entry) as packed, open(path, "wb") as unpacked:
                # Counts what comes out; the sizes an archive states can be wrong.
                while chunk := packed.read(1024 * 1024):
                    left -= len(chunk)
                    if left < 0:
                        refuse(f"it holds more than {max_bytes / (1024 * 1024):g} MB")
                    unpacked.write(chunk)


if __name__ == "__main__":
    unpack(sys.argv[1], sys.argv[2], int(sys.argv[3]))

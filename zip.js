// A minimal zip writer. The same files always give the same bytes: every entry has the same date and permissions.
import { crc32, deflateRawSync } from "node:zlib";

const DATE = (1 << 5) | 1; // 1980-01-01, the earliest a zip can hold.
const VERSION = 20, UTF8 = 0x0800, DEFLATE = 8, UNIX = 3 << 8, MODE = 0o100644;

/** entries: [{ name, data }], the name with forward slashes. */
export function zip(entries) {
  const parts = [], directory = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const path = Buffer.from(name), packed = deflateRawSync(data, { level: 9 });
    // The fields a file's own header and its line in the directory share.
    const common = Buffer.alloc(26);
    common.writeUInt16LE(VERSION, 0);
    common.writeUInt16LE(UTF8, 2);
    common.writeUInt16LE(DEFLATE, 4);
    common.writeUInt16LE(DATE, 8);
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(packed.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(path.length, 22);

    const line = Buffer.alloc(46);
    line.write("PK\x01\x02", "latin1");
    line.writeUInt16LE(UNIX | VERSION, 4);
    common.copy(line, 6);
    line.writeUInt32LE(MODE * 0x10000, 38);
    line.writeUInt32LE(offset, 42);
    directory.push(line, path);

    parts.push(Buffer.from("PK\x03\x04", "latin1"), common, path, packed);
    offset += 4 + common.length + path.length + packed.length;
  }
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", "latin1");
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.reduce((size, { length }) => size + length, 0), 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...directory, end]);
}

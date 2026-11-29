import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, type KeyObject, sign } from 'node:crypto';
import { it } from 'node:test';
import { readCrx } from '../crx';

/** A protobuf varint. */
function varint(value: number): Buffer {
  const bytes: number[] = [];
  let rest = value;
  while (rest >= 0x80) {
    bytes.push((rest % 128) | 0x80);
    rest = Math.floor(rest / 128);
  }
  bytes.push(rest);
  return Buffer.from(bytes);
}

/** A length-delimited protobuf field. */
function field(number: number, value: Buffer): Buffer {
  return Buffer.concat([varint(number * 8 + 2), varint(value.length), value]);
}

/** A uint32 in little-endian order. */
function u32(value: number): Buffer {
  const out = Buffer.alloc(4);
  out.writeUInt32LE(value);
  return out;
}

/** The DER SubjectPublicKeyInfo of `key`. */
function der(key: KeyObject): Buffer {
  return key.export({ type: 'spki', format: 'der' });
}

/** Writes a CRX3 file the way Chrome's packer does, with the CRX id taken from `idKey`. */
function packCrx(
  archive: Buffer,
  signer: { publicKey: KeyObject; privateKey: KeyObject },
  idKey = signer.publicKey
): Buffer {
  const crxId = createHash('sha256').update(der(idKey)).digest().subarray(0, 16);
  const signedHeader = field(1, crxId);
  const signed = Buffer.concat([
    Buffer.from('CRX3 SignedData\x00', 'latin1'),
    u32(signedHeader.length),
    signedHeader,
    archive
  ]);
  const proof = Buffer.concat([
    field(1, der(signer.publicKey)),
    field(2, sign('sha256', signed, signer.privateKey))
  ]);
  const header = Buffer.concat([field(2, proof), field(10000, signedHeader)]);
  return Buffer.concat([
    Buffer.from('Cr24', 'latin1'),
    u32(3),
    u32(header.length),
    header,
    archive
  ]);
}

const signer = generateKeyPairSync('rsa', { modulusLength: 2048 });
const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
const archive = Buffer.from('PK zip bytes');

it('returns the signing key and the archive of a valid CRX', () => {
  const crx = readCrx(packCrx(archive, signer));
  assert.ok(crx.key.equals(der(signer.publicKey)));
  assert.ok(crx.archive.equals(archive));
});

it('refuses a CRX whose archive changed after signing', () => {
  const file = packCrx(archive, signer);
  file.writeUInt8(file.readUInt8(file.length - 1) ^ 1, file.length - 1);
  assert.throws(() => readCrx(file), /does not match its contents/);
});

it('refuses a CRX whose id comes from a key that did not sign it', () => {
  assert.throws(
    () => readCrx(packCrx(archive, signer, other.publicKey)),
    /does not come from any of its signing keys/
  );
});

import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

// The publish workflow's sign job runs this file with Node's own TypeScript support and
// no install, so it imports only Node's built-in modules.

/** A CRX3 file whose signatures checked out. */
export interface Crx {
  /** The DER SubjectPublicKeyInfo of the key the extension id comes from. */
  key: Buffer;
  /** The zip of the extension. */
  archive: Buffer;
}

// Chrome signs this prefix, the signed header data and the archive (components/crx_file/crx_verifier.cc).
const SIGNATURE_CONTEXT = Buffer.from('CRX3 SignedData\x00', 'latin1');

/** Reads a protobuf varint at `offset` and returns it with the offset after it. */
function varint(data: Buffer, offset: number): [number, number] {
  let value = 0;
  let scale = 1;
  for (let at = offset; at < data.length && at < offset + 8; at++) {
    const byte = data[at] as number;
    value += (byte & 0x7f) * scale;
    if (byte < 0x80) {
      return [value, at + 1];
    }
    scale *= 128;
  }
  throw new Error('The CRX header has a broken varint.');
}

/**
 * The length-delimited fields of a protobuf message, as field number and bytes.
 * CRX3 headers hold nothing else, so other wire types are skipped.
 */
function fields(message: Buffer): Array<[number, Buffer]> {
  const found: Array<[number, Buffer]> = [];
  let at = 0;
  while (at < message.length) {
    const [tag, next] = varint(message, at);
    const field = Math.floor(tag / 8);
    const type = tag % 8;
    if (type === 0) {
      at = varint(message, next)[1];
    } else if (type === 1) {
      at = next + 8;
    } else if (type === 5) {
      at = next + 4;
    } else if (type === 2) {
      const [length, start] = varint(message, next);
      if (start + length > message.length) {
        throw new Error('The CRX header has a field longer than the header.');
      }
      found.push([field, message.subarray(start, start + length)]);
      at = start + length;
    } else {
      throw new Error(`The CRX header has an unknown wire type ${type}.`);
    }
  }
  return found;
}

/**
 * Parses a CRX3 file and checks it as Chrome does: every RSA signature must
 * verify, and the CRX id must come from one of the signing keys. ECDSA proofs,
 * which only the store adds, are not checked. Throws when anything is wrong.
 */
export function readCrx(file: Buffer): Crx {
  if (file.length < 12 || file.toString('latin1', 0, 4) !== 'Cr24') {
    throw new Error('The file is not a CRX: it does not start with Cr24.');
  }
  if (file.readUInt32LE(4) !== 3) {
    throw new Error(`The CRX is version ${file.readUInt32LE(4)}, not 3.`);
  }
  const headerEnd = 12 + file.readUInt32LE(8);
  if (headerEnd > file.length) {
    throw new Error('The CRX header is longer than the file.');
  }
  const header = fields(file.subarray(12, headerEnd));
  const archive = file.subarray(headerEnd);

  const signedHeader = header.find(([field]) => field === 10000)?.[1];
  if (!signedHeader) {
    throw new Error('The CRX has no signed header data.');
  }
  const crxId = fields(signedHeader).find(([field]) => field === 1)?.[1];
  if (crxId?.length !== 16) {
    throw new Error('The CRX signed header data has no 16-byte CRX id.');
  }

  const length = Buffer.alloc(4);
  length.writeUInt32LE(signedHeader.length);
  const signed = Buffer.concat([SIGNATURE_CONTEXT, length, signedHeader, archive]);

  const proofs = header.filter(([field]) => field === 2).map(([, proof]) => fields(proof));
  if (proofs.length === 0) {
    throw new Error('The CRX has no RSA signature.');
  }
  let key: Buffer | undefined;
  for (const proof of proofs) {
    const publicKey = proof.find(([field]) => field === 1)?.[1];
    const signature = proof.find(([field]) => field === 2)?.[1];
    if (!publicKey || !signature) {
      throw new Error('The CRX has an RSA proof without a key or a signature.');
    }
    const keyObject = createPublicKey({ key: publicKey, format: 'der', type: 'spki' });
    if (!verify('sha256', signed, keyObject, signature)) {
      throw new Error('An RSA signature of the CRX does not match its contents.');
    }
    if (createHash('sha256').update(publicKey).digest().subarray(0, 16).equals(crxId)) {
      key = publicKey;
    }
  }
  if (!key) {
    throw new Error('The CRX id does not come from any of its signing keys.');
  }
  return { key, archive };
}

/**
 * `node crx.ts <file.crx> <public-key.pem> <archive.zip>` checks that the CRX
 * is signed by the key in the PEM file, and writes its zip to `archive.zip`.
 */
function main(args: string[]): void {
  const [crxPath, keyPath, archivePath] = args;
  if (!crxPath || !keyPath || !archivePath) {
    throw new Error('Usage: node crx.ts <file.crx> <public-key.pem> <archive.zip>');
  }
  const expected = createPublicKey(readFileSync(keyPath)).export({ type: 'spki', format: 'der' });
  const crx = readCrx(readFileSync(crxPath));
  if (!crx.key.equals(expected)) {
    throw new Error(`${crxPath} is not signed by the key in ${keyPath}.`);
  }
  writeFileSync(archivePath, crx.archive);
  console.log(`${crxPath} is signed by the key in ${keyPath}.`);
}

if (import.meta.main) {
  main(process.argv.slice(2));
}

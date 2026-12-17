// Renova a autorização do Spotify. Nada secreto é impresso na tela.
import { generateKeyPairSync, privateDecrypt, createDecipheriv, randomBytes, constants } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function prepare(now = Date.now()) {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 3072 });
  const setupKey = randomBytes(32).toString('base64url');
  return {
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    variables: `OGG_SETUP_KEY="${setupKey}"\nOGG_SETUP_EXPIRES_AT="${now + 7200000}"\nOGG_SETUP_PUBLIC_KEY="${publicKey.export({ type: 'spki', format: 'pem' }).trim()}"\n`,
    link: 'https://oggspotify.vercel.app/api/conectar?chave=' + setupKey
  };
}
export function open(code, privateKey) {
  const bytes = value => Buffer.from(value, 'base64url');
  const envelope = JSON.parse(bytes(code.trim()).toString());
  const key = privateDecrypt({ key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, bytes(envelope.key));
  const decipher = createDecipheriv('aes-256-gcm', key, bytes(envelope.iv)); decipher.setAuthTag(bytes(envelope.tag));
  const data = JSON.parse(Buffer.concat([decipher.update(bytes(envelope.data)), decipher.final()]));
  return `SPOTIFY_REFRESH_TOKEN="${data.refreshToken}"\nSPOTIFY_AUTHORIZED_AT="${new Date(data.createdAt).toISOString().slice(0, 10)}"\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = '.reconexao/', step = process.argv[2];
  if (step === 'preparar') {
    mkdirSync(dir, { recursive: true });
    const data = prepare();
    writeFileSync(dir + 'chave-privada.pem', data.privateKey, { mode: 0o600 });
    writeFileSync(dir + '1-variaveis-para-vercel.txt', data.variables, { mode: 0o600 });
    writeFileSync(dir + '2-link-para-abrir.txt', data.link + '\n', { mode: 0o600 });
    writeFileSync(dir + '3-cole-o-codigo-aqui.txt', '', { mode: 0o600 });
    console.log('Pronto. Siga os arquivos 1, 2 e 3 da pasta .reconexao. O link vale por 2 horas.');
  } else if (step === 'abrir') {
    try {
      writeFileSync(dir + '4-novas-variaveis.txt', open(readFileSync(dir + '3-cole-o-codigo-aqui.txt', 'utf8'), readFileSync(dir + 'chave-privada.pem', 'utf8')), { mode: 0o600 });
      console.log('Pronto. Copie o conteúdo de .reconexao/4-novas-variaveis.txt para a Vercel e depois apague a pasta .reconexao.');
    } catch { console.error('Não consegui abrir o código. Confira se colou o código inteiro no arquivo 3.'); process.exitCode = 1; }
  } else console.log('Use: node tools/reconectar.mjs preparar   ou   node tools/reconectar.mjs abrir');
}

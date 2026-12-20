/**
 * Lê a imagem escolhida pelo usuário e devolve um JPEG quadrado pequeno (data URL).
 * Com `maxChars`, baixa a qualidade até a data URL caber (o Firestore guarda a foto dentro do documento).
 */
export async function fileToPhoto(file: File, size = 160, maxChars = Infinity): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Escolha uma imagem');

  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('Não deu pra abrir essa imagem');
  });
  try {
    // Recorte quadrado central: lado = menor dimensão.
    const side = Math.min(bitmap.width, bitmap.height);
    const sx = (bitmap.width - side) / 2;
    const sy = (bitmap.height - side) / 2;

    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Não deu pra processar a imagem');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, size, size);
    for (const quality of [0.82, 0.7, 0.58, 0.46, 0.34]) {
      const url = canvas.toDataURL('image/jpeg', quality);
      if (url.length <= maxChars) return url;
    }
    throw new Error('Essa foto ficou grande demais. Tenta outra?');
  } finally {
    bitmap.close();
  }
}

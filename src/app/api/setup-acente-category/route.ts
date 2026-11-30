export function GET() {
  return Response.json(
    { error: "Toplu varsayılan kategori ataması kaldırıldı. İşletme kategorisini kendi kaydından seçin." },
    { status: 410 },
  );
}

import TryOnWorkspace from "../../src/components/TryOnWorkspace";
export default async function TryOnPage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const params = await searchParams;
  return <TryOnWorkspace initialMode={params.mode === "photo" ? "photo" : "live"} />;
}

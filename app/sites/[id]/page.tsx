import SiteClientShell from "./SiteClientShell";

export default async function SitePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <SiteClientShell id={id} />;
}

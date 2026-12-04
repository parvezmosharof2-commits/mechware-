import { CompanyProfileProjectEditView } from '../../../../components/CompanyProfileProjectEditView';

export default async function CompanyProfileProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CompanyProfileProjectEditView id={id} />;
}

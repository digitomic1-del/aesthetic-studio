import BookingPortal from "./BookingPortal";

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function ReservarPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <BookingPortal slug={decodeURIComponent(slug).toLowerCase()} />;
}

import BookingPortal from "./BookingPortal";

export const revalidate = 60;

export default async function ReservarPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <BookingPortal slug={decodeURIComponent(slug).toLowerCase()} />;
}

import type { Metadata } from "next";
import { TripPage } from "@/presentation/trip/components/trip-page";

export const metadata: Metadata = {
  title: "Активная поездка — RouteCraft",
  description: "Выполнение многоадресного маршрута RouteCraft.",
};

export default function Page() {
  return <TripPage />;
}


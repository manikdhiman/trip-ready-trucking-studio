import { createFileRoute } from "@tanstack/react-router";
import { HighwayXApp } from "@/features/highwayx/HighwayXApp";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "HighwayX | Fleet operations" },
      { name: "description", content: "HighwayX keeps driver trips, documents and dispatch operations in one clear workspace." },
      { property: "og:title", content: "HighwayX | Fleet operations" },
      { property: "og:description", content: "Driver trip management and fleet operations for HighwayX Logistics." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  return <HighwayXApp />;
}

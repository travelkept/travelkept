import "./app.css";
import { TripScreen, type TripView } from "./TripScreen";

export function App({ trip }: { trip?: TripView | undefined }) {
  if (!trip) {
    return (
      <main className="empty">
        <h1>No trips yet</h1>
        <p>Importing photos and creating trips come next.</p>
      </main>
    );
  }
  return <TripScreen trip={trip} />;
}

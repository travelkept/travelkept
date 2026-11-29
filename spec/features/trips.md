# Trips

A trip is the workspace everything else lives in ([concepts.md](../concepts.md), "Trip"). This
doc covers creating one; choosing between trips comes later.

## Creating a trip

- The user gives a **name**, which is required, and a **home zone**, prefilled with the device's
  current zone and editable. The home zone only fills in times that carry no zone of their own
  ([concepts.md](../concepts.md), "Time").
- The app makes the trip's identifier ([trip-format.md](../trip-format.md), "trip.json"); the
  user never sees or types it.
- The trip is saved at once, empty, so importing photos into it is the next step, not part of
  creating it.
- A date range is not asked for at creation; the timeline already spans the trip's logs. The
  optional range in [concepts.md](../concepts.md), "Trip", can be set later.

## Several trips

For now a device holds one trip: with none, the app shows the new-trip form; with one, it shows
that trip and offers no way to create another. A list of trips to choose from comes with the
second trip.

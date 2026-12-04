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
- Until the app is installed, the form says how to install it, below any error from importing
  a trip ([platform.md](../platform.md), "Installing"). Creating the first trip asks the browser
  to keep the app's storage.

## Several trips

For now a device holds one trip: with none, the app shows the new-trip form; with one, it shows
that trip and offers no way to create another. A list of trips to choose from comes with the
second trip.

## Exporting a trip

- **Export trip** is in the menu beside the trip's title. It saves the trip as one archive
  ([trip-format.md](../trip-format.md), "Where the folders live") where the browser saves
  downloads.
- The file is named by the trip's name and its first day, `Japan & Hawaii 2026-10-20.zip`. The
  first day is the first log's local date, as the timeline shows it; a trip with no logs uses its
  name alone. Characters a file name cannot hold (`/ \ : * ? " < > |` and control characters)
  become `-`, leading dots and spaces are dropped, and the name is cut to 100 characters, as a
  person counts them, before `.zip`, so a letter or emoji is never split. A name that leaves
  nothing is saved as `trip.zip`.
- **Import a trip** is on the new-trip form, beside creating a trip. The trip opens as it was
  exported. While a device holds one trip, a trip is imported only on a device with none, and an
  archive of a trip the device already holds is refused. Whether importing one should replace or
  merge with the trip waits for several trips ([open-questions.md](../open-questions.md)).
- An archive that cannot be imported shows the error naming what is wrong, above the form, which
  stays as it was ([implementation-guidelines.md](../implementation-guidelines.md), "Errors").

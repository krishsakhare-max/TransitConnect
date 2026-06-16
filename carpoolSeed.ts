import { CityId, CarpoolRequest } from "./types";

const createUpcomingTime = (minutesFromNow: number) => {
  const date = new Date();
  date.setMinutes(date.getMinutes() + minutesFromNow, 0, 0);
  return date.toISOString();
};

const bangaloreSeeds: CarpoolRequest[] = [
  {
    id: "seed-bangalore-carpool-1",
    riderName: "Asha",
    riderEmail: "asha@transit.example",
    pickupNodeId: "koramangala",
    destinationNodeId: "whitefield",
    departureAt: createUpcomingTime(45),
    seatsAvailable: 2,
    note: "Leaving after work, okay with one quick stop near Indiranagar.",
    createdAt: new Date().toISOString(),
    acceptedBy: [],
  },
  {
    id: "seed-bangalore-carpool-2",
    riderName: "Rahul",
    riderEmail: "rahul@transit.example",
    pickupNodeId: "jayanagar",
    destinationNodeId: "mg-road",
    departureAt: createUpcomingTime(70),
    seatsAvailable: 3,
    note: "Good option for riders heading into the CBD before rush hour gets worse.",
    createdAt: new Date().toISOString(),
    acceptedBy: [],
  },
  {
    id: "seed-bangalore-carpool-3",
    riderName: "Neha",
    riderEmail: "neha@transit.example",
    pickupNodeId: "hebbal",
    destinationNodeId: "airport",
    departureAt: createUpcomingTime(110),
    seatsAvailable: 1,
    note: "Airport drop with one cabin bag each preferred.",
    createdAt: new Date().toISOString(),
    acceptedBy: [],
  },
];

const ahmedabadSeeds: CarpoolRequest[] = [
  {
    id: "seed-ahmedabad-carpool-1",
    riderName: "Amit",
    riderEmail: "amit@transit.example",
    pickupNodeId: "paldi",
    destinationNodeId: "motera-stadium",
    departureAt: createUpcomingTime(50),
    seatsAvailable: 2,
    note: "Can pick up near Paldi and drop close to Motera Stadium.",
    createdAt: new Date().toISOString(),
    acceptedBy: [],
  },
  {
    id: "seed-ahmedabad-carpool-2",
    riderName: "Nisha",
    riderEmail: "nisha@transit.example",
    pickupNodeId: "vastral-gam",
    destinationNodeId: "gandhigram",
    departureAt: createUpcomingTime(75),
    seatsAvailable: 3,
    note: "East-side commute, okay with a short detour via Kalupur.",
    createdAt: new Date().toISOString(),
    acceptedBy: [],
  },
  {
    id: "seed-ahmedabad-carpool-3",
    riderName: "Parth",
    riderEmail: "parth@transit.example",
    pickupNodeId: "ranip",
    destinationNodeId: "gift-city",
    departureAt: createUpcomingTime(95),
    seatsAvailable: 1,
    note: "North-west to Gandhinagar corridor ride.",
    createdAt: new Date().toISOString(),
    acceptedBy: [],
  },
];

export const seededCarpoolRequestsByCity: Record<CityId, CarpoolRequest[]> = {
  bangalore: bangaloreSeeds,
  ahmedabad: ahmedabadSeeds,
};

export const getSeededCarpoolRequests = (cityId: CityId) =>
  seededCarpoolRequestsByCity[cityId] ?? bangaloreSeeds;

export type TripSettings = {
  keepScreenAwakeDuringTrip: boolean;
};

export interface TripSettingsRepository {
  get(): Promise<TripSettings>;
  save(settings: TripSettings): Promise<void>;
}

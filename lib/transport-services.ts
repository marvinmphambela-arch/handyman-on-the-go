export const RUBBLE_REMOVAL = "Rubble Removal";
export const SMALL_MOVES = "Small House & Office Moves";
export const transportServices = [RUBBLE_REMOVAL, SMALL_MOVES];

export const vehiclePhotoAngles = ["Front", "Back", "Left side", "Right side"] as const;

export const vehicleTypes = [
  { value: "Bakkie", label: "Pick-up", outline: "M3 16v-5h8l3-5h5l4 5h7v5h-2m-6 0h-9m-6 0H3" },
  { value: "Van", label: "Van", outline: "M3 16V6h18l8 5v5h-2m-6 0h-8m-6 0H3" },
  { value: "Truck", label: "Truck", outline: "M2 16V4h17v12m0-9h6l5 5v4h-3m-6 0h-8m-6 0H2" },
] as const;

export function vehicleTypeLabel(value: string) {
  return vehicleTypes.find(type => type.value === value)?.label ?? value;
}

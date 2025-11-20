import request from "@/utils/request"

export async function loadBuildings() {
    const buildingData = await request.get("load_building");
  return buildingData.data[0].geojson.features;
}


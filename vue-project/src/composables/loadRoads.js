import request from "@/utils/request"

// 前端请求路网数据
export async function loadRoads() {
  try {
    const response = await request.get("load_road");
    return response.data[0].geojson.features;
  } catch (err) {
    console.error("加载路网失败:", err);
    return [];
  }
}

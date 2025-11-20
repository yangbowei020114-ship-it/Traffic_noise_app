import {location, destination} from '@/composables/routeState';
import request from '../utils/request'
import { ref } from 'vue';
import * as turf from '@turf/turf';

export let routegeojson = ref(null);
export let mergedLinegeojson = ref(null);




export async function HandleGenerateRoute(map) {
  console.log("接收到的map对象：", map);

  // 非空起终点判断
  if (!location.value || !destination.value) {
    alert("没有起终点");
    return;
  }
  if (location.value === null) {
    alert("没有起点");
    return;
  }
  if (destination.value === null) {
    alert("没有终点");
    return;
  }
  

  //传递现在起点和终点的坐标到后端
  try{
    const params = {
      source: [...location.value],
      destination: [...destination.value]
    };
    // 向后端传递
    console.log("location.value:", location.value);
    console.log("destination.value:", destination.value);

    const res = await request.get('/generateRoute', { params });
    // 接收后端传递
    console.log("后端传递的路线数据:", res.data);

    const routefeature = res.data.route.map(item => {
      return {
        type:'Feature',
        geometry: JSON.parse(item.geom_geojson),
        properties: {
          seq: item.seq,
          node:item.node,
          edge:item.edge
        }
      }
    })

    console.log("routerfeatures的路线数据:", routefeature);


const userStart = [location.value[0], location.value[1]];
const userEnd = [destination.value[0], destination.value[1]];

// 第一步：过滤和排序
const validFeatures = routefeature
  .filter(f => f.geometry && f.geometry.coordinates)
  .sort((a, b) => a.properties.seq - b.properties.seq);

const allCoords = [];

// 第二步：找到与起点最近的路线段，并确定方向
let firstFeatureIndex = -1;
let minDist = Infinity;
let firstCoords = null;

for (let i = 0; i < validFeatures.length; i++) {
  const f = validFeatures[i];
  const coords = f.geometry.type === 'LineString'
    ? f.geometry.coordinates
    : f.geometry.coordinates.flat();

  const distToStart = turf.distance(turf.point(userStart), turf.point(coords[0]));
  const distToEnd = turf.distance(turf.point(userStart), turf.point(coords[coords.length - 1]));
  const min = Math.min(distToStart, distToEnd);

  if (min < minDist) {
    minDist = min;
    firstFeatureIndex = i;
    firstCoords = [...coords];
    if (distToEnd < distToStart) {
      firstCoords.reverse(); // 保证方向从用户起点开始
    }
  }
}

// 初始化路径
allCoords.push(...firstCoords);

// 移除已使用段
validFeatures.splice(firstFeatureIndex, 1);

// 第三步：顺序拼接剩下的段，确保方向对接
while (validFeatures.length > 0) {
  const lastPoint = allCoords[allCoords.length - 1];
  let minDist = Infinity;
  let nextIndex = -1;
  let nextCoords = null;

  for (let i = 0; i < validFeatures.length; i++) {
    const f = validFeatures[i];
    const coords = f.geometry.type === 'LineString'
      ? f.geometry.coordinates
      : f.geometry.coordinates.flat();

    const distToStart = turf.distance(turf.point(lastPoint), turf.point(coords[0]));
    const distToEnd = turf.distance(turf.point(lastPoint), turf.point(coords[coords.length - 1]));
    const min = Math.min(distToStart, distToEnd);

    if (min < minDist) {
      minDist = min;
      nextIndex = i;
      nextCoords = [...coords];
      if (distToEnd < distToStart) {
        nextCoords.reverse(); // 调整方向
      }
    }
  }

  if (nextIndex === -1) {
    console.warn("未能找到可连接的路段");
    break;
  }

  allCoords.push(...nextCoords.slice(1)); // 避免重复
  validFeatures.splice(nextIndex, 1);
}

// 如果你还想确认是否接到了终点附近：
const lastCoord = allCoords[allCoords.length - 1];
const finalDist = turf.distance(turf.point(lastCoord), turf.point(userEnd));
if (finalDist > 0.05) {
  console.warn("⚠️ 最终点距预期终点超过50米，可能存在断裂");
}


  const mergedLineString = {
  type: 'Feature',
  geometry: {
    type: 'LineString',
    coordinates: allCoords
  },
  properties: {
    merged: true
  }
};

    // const routegeojson = {
    //   type: 'FeatureCollection',
    //   features: routefeature
    // }
  //返回的多段线
 routegeojson.value = {
  type: 'FeatureCollection',
  features: routefeature  // 直接放features数组
};

// 合并的linestring
  mergedLinegeojson.value = {
  type: 'FeatureCollection',
  features: [mergedLineString]
  }


    console.log("生成的路线geojson:", routegeojson.value);
    console.log("生成的合并路线geojson:", mergedLinegeojson.value);

  // 将路线添加到地图上
  if (map.getSource('route')) {
  // 如果之前加过，就更新数据
  map.getSource('route').setData(routegeojson.value);
} else {
if (map.getSource('route')) {
  map.getSource('route').setData(routegeojson.value);
} else {
  map.addSource('route', { type: 'geojson', data: routegeojson.value });
  map.addLayer({
    id: 'route-line',
    type: 'line',
    source: 'route',
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': '#ff0000', 'line-width': 5, 'line-opacity': 0.9 }
  },
  'buildings-layer'); // 在建筑图层之上
}

}
  console.log("路线生成成功可视化");
    
   
  } catch (error) {
    console.error("生成路线失败前端问题:", error);
    alert("生成路线失败，请稍后再试");
  }
}
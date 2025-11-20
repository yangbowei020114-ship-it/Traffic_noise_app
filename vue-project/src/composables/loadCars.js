import mapboxgl from 'mapbox-gl';
import request from '../utils/request'
import { createGeoJSON } from './createGeoJSON';

import * as turf from '@turf/turf';
import {mergedLinegeojson} from '@/composables/generateRoute'
import { ref } from 'vue';




let previousPositions = {};
let lastGeoJSON = null; // 缓存上一次的 GeoJSON 数据

export function load_cars(time, map, sel, store) {
  request
    .get('get_cars_time?time=' + time)
    .then(response => {
      const features = response.data[0].row_to_json.features;

      // ✅ 构建当前时刻车辆坐标字典（更高效）
      const newPositions = Object.fromEntries(
        features.map(f => [f.properties.id, f.geometry.coordinates])
      );
      store.vehicleLocation = newPositions;

      // ✅ 使用缓存优化：只有第一次才创建 GeoJSON
      if (!map.value.getSource('cars')) {
        lastGeoJSON = createGeoJSON(response.data);

        map.value.addSource('cars', {
          type: 'geojson',
          data: lastGeoJSON
        });

        const layerConfig = {
          id: 'cars-layer',
          type: 'circle',
          source: 'cars',
          paint: {}
        };

        if (sel === 'Speed') {
          layerConfig.paint = {
            'circle-radius': [
              'case',
              ['==', ['get', 'id'], 'vehicle_user_1750830642700_yo54lbcnv'], 8,
              ['==', ['get', 'type'], 1], 8,
              ['==', ['get', 'type'], 0], 6,
              5
            ],
            'circle-color': [
              'case',
              ['==', ['get', 'id'], 'vehicle_user_1750830642700_yo54lbcnv'], '#ff00e1',
              ['all', ['==', ['get', 'type'], 1], ['<', ['get', 'speed'], 5.55]], '#012fff',
              ['all', ['==', ['get', 'type'], 1], ['<', ['get', 'speed'], 11.11]], '#0824a1',
              ['all', ['==', ['get', 'type'], 1], ['>=', ['get', 'speed'], 11.11]], '#04135b',
              ['all', ['==', ['get', 'type'], 0], ['<', ['get', 'speed'], 5.55]], '#00ff00',
              ['all', ['==', ['get', 'type'], 0], ['<', ['get', 'speed'], 11.11]], '#ffa500',
              ['all', ['==', ['get', 'type'], 0], ['>=', ['get', 'speed'], 11.11]], '#ff0000',
              '#292c34'
            ],
            'circle-stroke-width': [
              'case',
              ['==', ['get', 'id'], 'vehicle_user_1750830642700_yo54lbcnv'], 2,
              0
            ],
            'circle-stroke-color': [
              'case',
              ['==', ['get', 'id'], 'vehicle_user_1750830642700_yo54lbcnv'], '#000000',
              '#FFFFFF'
            ]
          };
        } else {
          layerConfig.paint = {
            'circle-radius': [
              'case',
              ['==', ['get', 'type'], 'veh_electrical'], 8,
              ['==', ['get', 'type'], 'veh_passenger'], 6,
              5
            ],
            'circle-color': [
              'case',
              ['>', ['get', 'acceleration'], 0], '#00ff00',
              ['<', ['get', 'acceleration'], 0], '#ff0000',
              '#292c34'
            ]
          };
        }

        map.value.addLayer(layerConfig);
        map.value.moveLayer('cars-layer');
      } else {
        // ✅ 更新数据而不重建图层
        if (!lastGeoJSON) lastGeoJSON = createGeoJSON(response.data);
        else {
          lastGeoJSON.features = features;
        }

        const source = map.value.getSource('cars');
        if (source) source.setData(lastGeoJSON);
      }

      // ✅ 更新上一帧位置信息
      previousPositions = newPositions;
    })
    .catch(error => {
      console.log('Error fetching cars:', error);
    });
}

//set mouse
function mouseEvent(map) {
    map.value.on('mouseenter', 'cars-layer', () => {
        map.value.getCanvas().style.cursor = 'pointer';
    });
    map.value.on('mouseleave', 'cars-layer', () => {
        map.value.getCanvas().style.cursor = '';
    });
}

// Handle click events and display car-related information in a popup
function handlerPopup(map) {
    const popup = new mapboxgl.Popup({
        closeButton: true,
        closeOnClick: true
    })
    map.value.on('click', 'cars-layer', (e) => {
        console.log("click at:", e.lngLat)
        const coordinates = e.features[0].geometry.coordinates.slice();  // Get the coordinates of the clicked feature
        const description = `speed: ${e.features[0].properties.speed}km/h <br>
        acceleration: ${e.features[0].properties.acceleration}m/s^2<br>
        lng: ${coordinates[0]}<br>
        lat: ${coordinates[1]}`;
        popup.setLngLat(coordinates).setHTML(description).addTo(map.value)
    })
}

// Linear interpolation function,
function lerp(start, end, t) {
    return start * (1 - t) + end * t;
}

// Animation transition function
function animateCarMovement(newPositions, previousPositions, data, map) {
    const startTime = performance.now();

    function animateFrame(currentTime) {
        const elapsed = currentTime - startTime;
        const t = Math.min(elapsed / animationDuration, 1); // 计算动画进度 0 到 1
        //console.log("data: " ,data)

        let interpolatedData = data[0].row_to_json.features.map(item => {
            const id = item.properties.id;
            const previousPos = previousPositions[id] || item.geometry.coordinates;
            const targetPos = newPositions[id];

            // 检查 targetPos 是否存在
            if (!targetPos) {
                console.warn(`Missing target position for vehicle with id: ${id}`);
                return null; // 跳过此条数据
            }

            // 对每个车辆的经纬度进行线性插值
            const interpolatedPos = [
                lerp(previousPos[0], targetPos[0], t), // Linear interpolation lng
                lerp(previousPos[1], targetPos[1], t)  // Linear interpolation lat
            ];
            //console.log("interpolatedPos:",interpolatedPos);

            return {
                "type": "Feature",
                "geometry": {
                    "type": "Point",
                    "coordinates": interpolatedPos
                },
                "properties": item.properties
            };
        }).filter(item => item !== null); // 移除 null 项


        // 打印结果，确认数据
        //console.log("interpolatedData:", interpolatedData);
        // 更新地图上的车辆位置
        map.value.getSource('cars').setData({
            "type": "FeatureCollection",
            "features": interpolatedData
        });

        // 如果动画没有结束，则继续下一帧
        if (t < 1) {
            requestAnimationFrame(animateFrame);  // 确保传递回调函数
        }
    }

    // 启动动画
    requestAnimationFrame(animateFrame); // 这里传递 animateFrame 函数，它会接收 currentTime
}





    
    let totalDistanceKm = ref(0);
    let totalTimeSeconds = ref(0);

    const silentCarPositions = []; // 全局记录

    



let carMarker = null; // 全局变量，用于存储车辆 Marker

export function generateCarPathByTimestep(map, startTime, endTime = 800, speed = 10) {
  const mergedLine = mergedLinegeojson.value.features.find(
    f => f.properties?.merged === true
  );
  console.log('🚗 合并后的路径线:', mergedLine);

  if (!mergedLine || !mergedLine.geometry?.coordinates || mergedLine.geometry.coordinates.length < 2) {
    console.warn("⚠️ 无效路线数据或点太少");
    return [];
  }

  // ✅ 去除重复坐标点（避免 zero-length segment 报错）
  const coords = mergedLine.geometry.coordinates.filter((coord, index, arr) => {
    if (index === 0) return true;
    const prev = arr[index - 1];
    return coord[0] !== prev[0] || coord[1] !== prev[1];
  });

  if (coords.length < 2) {
    console.warn("⚠️ 去除重复点后坐标点不足2个");
    return [];
  }

  const line = turf.lineString(coords);
  const totalLength = turf.length(line, { units: 'kilometers' }); // 路线总长度
  console.log("📏 路线总长度（km）:", totalLength);

  const steps = endTime - startTime + 1;
  const distancePerStep = totalLength / steps; // 每个时间步对应的距离
  console.log("🚶 每步距离:", distancePerStep, "km");

  const carPath = [];

  for (let i = 0; i < steps; i++) {
    const currentTime = startTime + i;
    const dist = distancePerStep * i;

    const point = turf.along(line, dist, { units: 'kilometers' });
    const coord = point.geometry.coordinates;

    carPath.push({ timestep: currentTime, coord });
  }
  return carPath;
}


export async function modifyMovingcd(map, currentTime, endTime = 800, speed = 10) {
  // 1️⃣ 生成基础路线
  const carPath = generateCarPathByTimestep(map, currentTime, endTime, speed);
  if (!carPath.length) return;
  console.log('生成的基础路线cd:', carPath);

  // 2️⃣ 调用后端生成调整路线
  const res = await request.post('generateCarRoute', { carPath });
  const adjustedPath = res.data.adjustedPath;
  console.log('前端收到调整后路线cd:', adjustedPath);

  const userID = 'user_1750830642700_yo54lbcnv'
  // 3️⃣ 调用后端保存接口，把调整后的路线和 userID 发过去
  const res2 = await request.post('saveCarRoute', { userID, previewOnly: false});
  console.log('✅ 保存到数据库的返回cd:', res2.data);

  } 









  // // 3️⃣ 绘制主路线
  // const lineCoords = adjustedPath.map(p => p.coord);
  // const routeGeojson = { type: 'Feature', geometry: { type: 'LineString', coordinates: lineCoords } };
  // if (map.getSource('adjustcarRoute')) {
  //   map.getSource('adjustcarRoute').setData(routeGeojson);
  // } else {
  //   map.addSource('adjustcarRoute', { type: 'geojson', data: routeGeojson });
  //   map.addLayer({
  //     id: 'carRouteLine',
  //     type: 'line',
  //     source: 'adjustcarRoute',
  //     layout: { 'line-join': 'round', 'line-cap': 'round' },
  //     paint: { 'line-color': 'red', 'line-width': 4 }
  //   });
  // }

  // // 4️⃣ 初始化 Marker 和邻居图层
  // if (!map.getSource('carMarker')) {
  //   map.addSource('carMarker', {
  //     type: 'geojson',
  //     data: { type: 'Feature', geometry: { type: 'Point', coordinates: adjustedPath[0].coord } }
  //   });
  //   map.addLayer({
  //     id: 'carMarkerLayer',
  //     type: 'circle',
  //     source: 'carMarker',
  //     paint: { 'circle-radius': 6, 'circle-color': '#007cbf' }
  //   });
  // }

  // const neighborLayers = [
  //   { id: 'neighborsFrontSameDir', color: 'purple' },
  //   { id: 'neighborsDiffDir', color: 'blue' },
  //   // { id: 'neighborsAll', color: 'yellow', opacity: 0.5 }
  // ];

  // neighborLayers.forEach(layer => {
  //   if (!map.getSource(layer.id)) {
  //     map.addSource(layer.id, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  //     map.addLayer({
  //       id: layer.id + 'Layer',
  //       type: 'circle',
  //       source: layer.id,
  //       paint: {
  //         'circle-radius': 6,
  //         'circle-color': layer.color,
  //         'circle-opacity': layer.opacity || 1,
  //         'circle-stroke-color': '#000',
  //         'circle-stroke-width': 1
  //       }
  //     });
  //   }
  // });

  // // // 5️⃣ 动画
  // // animateCar(adjustedPath, map);
// }

// function animateCar(adjustedPath, map) {
//   if (!adjustedPath || adjustedPath.length < 2) return;

//   const markerSource = map.getSource('carMarker');
//   const frontSameDirSource = map.getSource('neighborsFrontSameDir');
//   const diffDirSource = map.getSource('neighborsDiffDir');
//   const allSource = map.getSource('neighborsAll');

//   let startTime = null;
//   const startSimTime = adjustedPath[0].timestep;
//   const animationSpeedFactor = 0.5;

//   // 插值函数
//   function interpolateNeighbors(n1List, n2List, t) {
//     return n1List.map(n1 => {
//       const n2 = n2List.find(n => n.id === n1.id);
//       if (!n2) return n1;
//       return {
//         ...n1,
//         coord: [
//           n1.coord[0] + (n2.coord[0] - n1.coord[0]) * t,
//           n1.coord[1] + (n2.coord[1] - n1.coord[1]) * t
//         ]
//       };
//     });
//   }

//   function step(realTime) {
//     if (!startTime) startTime = realTime;
//     const elapsedSec = (realTime - startTime) / 1000;
//     const currentSimTime = startSimTime + elapsedSec * animationSpeedFactor;

//     // 找当前时间步
//     let i = 0;
//     while (i < adjustedPath.length - 1 && currentSimTime > adjustedPath[i + 1].timestep) i++;
//     if (i >= adjustedPath.length - 1) {
//       const last = adjustedPath[adjustedPath.length - 1];
//       updateSources(last);
//       return;
//     }

//     const p1 = adjustedPath[i];
//     const p2 = adjustedPath[i + 1];
//     const t = (currentSimTime - p1.timestep) / (p2.timestep - p1.timestep || 1);

//     // 插值主车坐标
//     const interpCoord = [
//       p1.coord[0] + (p2.coord[0] - p1.coord[0]) * t,
//       p1.coord[1] + (p2.coord[1] - p1.coord[1]) * t
//     ];
//     markerSource.setData({ type: 'Feature', geometry: { type: 'Point', coordinates: interpCoord } });

//     // 插值邻居
//     updateSources({
//       neighborsFrontSameDir: interpolateNeighbors(p1.neighborsFrontSameDir || [], p2.neighborsFrontSameDir || [], t),
//       neighborsDiffDir: interpolateNeighbors(p1.neighborsDiffDir || [], p2.neighborsDiffDir || [], t),
//       neighborsAll: interpolateNeighbors(p1.neighborsForDisplay || [], p2.neighborsForDisplay || [], t)
//     });

//     requestAnimationFrame(step);
//   }

//   function updateSources({ neighborsFrontSameDir = [], neighborsDiffDir = [], neighborsAll = [] }) {
//     frontSameDirSource.setData({
//       type: 'FeatureCollection',
//       features: neighborsFrontSameDir.map(n => ({
//         type: 'Feature',
//         geometry: { type: 'Point', coordinates: n.coord },
//         properties: { id: n.id, speed: n.speed }
//       }))
//     });

//     diffDirSource.setData({
//       type: 'FeatureCollection',
//       features: neighborsDiffDir.map(n => ({
//         type: 'Feature',
//         geometry: { type: 'Point', coordinates: n.coord },
//         properties: { id: n.id, speed: n.speed }
//       }))
//     });

//     if (allSource) { // 可选图层，防止不存在时报错
//       allSource.setData({
//         type: 'FeatureCollection',
//         features: neighborsAll.map(n => ({
//           type: 'Feature',
//           geometry: { type: 'Point', coordinates: n.coord },
//           properties: { id: n.id, speed: n.speed }
//         }))
//       });
//     }
//   }

//   requestAnimationFrame(step);
// }















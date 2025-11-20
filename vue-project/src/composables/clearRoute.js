import { location,destination } from '@/composables/routeState'


let startMarker = null
let endMarker = null

export function setStartMarker (marker){
  if (startMarker) startMarker.remove()
    startMarker = marker
}

export function setEndMarker(marker){
  if(endMarker) endMarker.remove()
  endMarker = marker
}

export function getMarkers() {
  return {startMarker , endMarker};
}

export function clearRoute(map) {
    if(!startMarker && !endMarker) {
       alert("没有起终点");
        return;
    }
    if(startMarker){
      startMarker.remove()
      startMarker = null
    }
    if(endMarker){
      endMarker.remove()
      endMarker = null
    }
    destination.value = null
    location.value = null
    console.log("清除起终点");

    if (map.getLayer('route-line')) {
    map.removeLayer('route-line');
  }

  // 判断数据源是否存在，存在则移除
  if (map.getSource('route')) {
    map.removeSource('route');
  }

  console.log("清除路线");
}
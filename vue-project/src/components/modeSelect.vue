<script setup>
  import { defineProps, defineEmits } from 'vue'
  import { computed } from 'vue'  
  const props = defineProps({
  modelValue: String, // 接收 v-model 绑定的值
})

const emit = defineEmits(['update:modelValue'])

// 绑定的内部值（用来双向同步）
const clickMode = computed({
  get: () => props.modelValue,
  set: (val) => emit('update:modelValue', val)
})
</script>

<template>
  <!-- 新增模式切换下拉框 -->
  <select v-model="clickMode" class="mode-switcher">
  <option value="building">Building Pattern</option>
  <option value="route">Route Pattern</option>
  <option value="receiver">Receiver Pattern</option>
  </select>
</template>

<style scoped>
  .mode-switcher {
  position: absolute;
  top: 200px;
  right: 10px;
  z-index: 10;
  padding: 4px 8px;
  font-size: 14px;
  border-radius: 4px;
  border: 1px solid #ccc;
  background-color: white;
}
</style>
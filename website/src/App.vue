<script setup lang="ts">
import { useScrollReveal } from './composables/useScrollReveal'
import SiteHeader from './components/SiteHeader.vue'
import HeroSection from './components/HeroSection.vue'
import PillarsShowcase from './components/PillarsShowcase.vue'
import ArchitectureSection from './components/ArchitectureSection.vue'
import EngineeringSection from './components/EngineeringSection.vue'
import CreatorSection from './components/CreatorSection.vue'

useScrollReveal()
</script>

<template>
  <div class="site-root">
    <SiteHeader />
    <main>
      <HeroSection />
      <PillarsShowcase />
      <ArchitectureSection />
      <EngineeringSection />
      <CreatorSection />
    </main>
  </div>
</template>

<style scoped>
.site-root {
  min-height: 100vh;
}
</style>

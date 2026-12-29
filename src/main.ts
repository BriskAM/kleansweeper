import '@fontsource-variable/bricolage-grotesque'
import './app.css'
import { mount } from 'svelte'
import { registerSW } from 'virtual:pwa-register'
import App from './App.svelte'

// A new version waits until the next launch, so it never interrupts a game.
registerSW({ immediate: true })
export default mount(App, { target: document.getElementById('app')! })

import CountryFlag from '../src/components/CountryFlag.vue'

export default { title: 'Shared/Details/Country flag' }

export const AllStates = {
  render: () => ({
    components: { CountryFlag },
    template: `<div class="flex items-center gap-5"><CountryFlag v-for="code in ['NL','BE','DE','FR']" :key="code" :code="code" /><CountryFlag code="NL" decorative /><CountryFlag :code="null" /></div>`,
  }),
}

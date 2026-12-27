const key = 'trial.preferences'
const prefs = JSON.parse(localStorage.getItem(key) ?? '{}')
export const ui = $state({dark: !!prefs.dark, ru: !!prefs.ru, compact: !!prefs.compact, id: 0, favorites: [] as number[]})
export function persist() {
  const {dark, ru, compact} = ui
  localStorage.setItem(key, JSON.stringify({dark, ru, compact}))
}
export function pin(id:number) {
  ui.favorites = ui.favorites.includes(id) ? ui.favorites.filter(x => x !== id) : [...ui.favorites,id]
}
export const t = (en:string,ru:string) => ui.ru ? ru : en
const records = [
 ['Vera North','Вера Норт','Archivist','Архивист','North pier','Северный причал','Keeps a second register of arrivals. The last boat carried no passengers, yet six names were added in blue ink.','Ведёт второй журнал прибытия. Последний катер пришёл пустым, но в журнале появились шесть имён синими чернилами.'],
 ['Oscar Vale','Оскар Вейл','Courier','Курьер','Glass market','Стеклянный рынок','Delivered an empty envelope at midnight.','В полночь доставил пустой конверт.'],
 ['Eva Stern','Ева Штерн','Witness','Свидетель','Old theatre','Старый театр','Recognised the lost key.','Узнала потерянный ключ.'],
 ['Leon Gray','Леон Грей','Watchmaker','Часовщик','South arcade','Южная галерея','Stopped all the clocks at dawn.','На рассвете остановил все часы.'],
 ['Alice Ross','Алиса Росс','Reporter','Журналист','Central station','Центральный вокзал','Has a photograph of the missing train.','У неё есть снимок пропавшего поезда.'],
 ['Martin West','Мартин Вест','Ferryman','Паромщик','North pier','Северный причал','Knows the river after dark.','Знает реку после заката.']
]
export const people = records.map(([a,b,c,d,e,f,g,h],id)=>({
 id, link:(id+1)%records.length,
 get name(){return t(a,b)}, get role(){return t(c,d)}, get place(){return t(e,f)},
 get description(){return t(g,h)},
 get tags(){return [id%2?t('Lead','Зацепка'):t('Contact','Контакт'),id%3?t('City','Город'):t('River','Река')]}
}))

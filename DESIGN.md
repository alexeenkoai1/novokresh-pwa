# Оформление «Перед парой»

Пользователь открывает приложение на несколько минут и сразу видит ближайшее занятие. Основное действие располагается под заголовком урока. Нижняя панель делится на четыре равные области, быстрые режимы стоят в одной сетке. Режимы чтения и тестирования дают приоритет одному вопросу или тезису за раз.

## Макеты Google Stitch

[Открыть проект «Перед парой» в Google Stitch](https://stitch.withgoogle.com/projects/11485823322468242823)

| Экран | Превью |
| --- | --- |
| Главная · Material 3 Expressive | [Android](design/android-home.webp) |
| Главная · Liquid Glass | [iPhone](design/ios-home.webp) |
| Карточки · Liquid Glass | [Карточки](design/ios-cards.webp) |
| Материалы и чтение | [Список](design/library.webp), [занятие](design/lesson.webp) |
| Экзаменационная практика | [Блиц](design/quiz.webp), [билет](design/ticket.webp) |
| Прогресс | [История занятий](design/progress.webp) |

## Рабочее приложение

Фон `#122b27`, поверхности `#193730` и `#24463d`, текст `#f3f6eb`, вспомогательный текст `#bbd5c6`. Акцент `#dfff99` отмечает основное действие и выбранное состояние. Manrope поддерживает кириллицу и загружается из проекта. Обложка с раскрытой тетрадью создана с помощью ImageGen и сохранена в WebP.

На Android нижняя панель использует принципы Material 3 Expressive Short Navigation Bar и локальные Material Symbols Rounded. На iPhone плавающая панель имитирует Liquid Glass с CSS-размытием фона, бликом по краю и линзой активной вкладки. Оба оформления учитывают безопасные области экрана. В настройках можно выбрать любое из оформлений и сделать панель непрозрачной. Системные параметры уменьшения движения, прозрачности и повышения контраста тоже учитываются. [Навигация Material 3](https://developer.android.com/develop/ui/compose/components/navigation-bar), [Material Symbols](https://fonts.google.com/icons), [Материалы Apple HIG](https://developer.apple.com/design/human-interface-guidelines/materials), [Konsta Glass](https://konstaui.com/react/glass)

Карточка следует за пальцем. Направление определяется по горизонтальному движению, перелистывание срабатывает по расстоянию или скорости, а на краях есть мягкое сопротивление. Вертикальная прокрутка, масштабирование щипком и работа кнопок сохранены. [Gestures от Эмиля Ковальски](https://aiforui.dev/skills/gestures)

Вкладки Android используют короткое проявление содержимого, а на iPhone углубление и возврат сопровождаются направленным движением. Панель навигации сохраняет позицию, ответ и разбор проявляются в учебном экране, окно настроек на телефоне открывается снизу. Переходы экранов используют прозрачность и преобразования. Следующее действие доступно сразу. Режим уменьшения движения убирает пространственные эффекты. [Material 3 Motion](https://m3.material.io/styles/motion), [Apple HIG Motion](https://developer.apple.com/design/human-interface-guidelines/motion)

Дизайн проверен на ясность иерархии, одинаковые отступы, видимые состояния, контраст, движение и управление с клавиатуры. [UI UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill), [Unslop](https://github.com/heydamir/unslop), [Impeccable](https://github.com/pbakaus/impeccable)

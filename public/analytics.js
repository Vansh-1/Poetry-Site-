window.dataLayer = window.dataLayer || []
window.gtag = function gtag() {
  window.dataLayer.push(arguments)
}

window.gtag('js', new Date())
window.gtag('config', 'G-0L28PSWFWR')

const analyticsScript = document.createElement('script')
analyticsScript.async = true
analyticsScript.src = 'https://www.googletagmanager.com/gtag/js?id=G-0L28PSWFWR'
document.head.appendChild(analyticsScript)

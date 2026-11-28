// agrandir_image.swift — agrandit une image ×4 avec le « super-resolution scaler »
// de VideoToolbox (apprentissage automatique d'Apple, macOS 26+, images ≤ 1920 px).
// Usage : swift agrandir_image.swift <entrée> <sortie.png> [--telecharger]
// Sans --telecharger, le script s'arrête (code 3) si le modèle d'Apple n'est pas
// encore présent sur le Mac, au lieu de le télécharger sans prévenir.
import AppKit
import CoreImage
import VideoToolbox

let args = CommandLine.arguments
guard args.count >= 3 else { print("usage: agrandir_image.swift <entrée> <sortie.png> [--telecharger]"); exit(1) }
let telecharger = args.contains("--telecharger")
let FACTEUR = 4 // seul facteur proposé par ce Mac (supportedScaleFactors)

guard VTSuperResolutionScalerConfiguration.isSupported else { print("non pris en charge sur ce Mac"); exit(2) }
print("facteurs possibles :", VTSuperResolutionScalerConfiguration.supportedScaleFactors)

guard let src = CIImage(contentsOf: URL(fileURLWithPath: args[1])) else { print("image illisible"); exit(1) }
let w = Int(src.extent.width), h = Int(src.extent.height)

guard let config = VTSuperResolutionScalerConfiguration(
    frameWidth: w, frameHeight: h, scaleFactor: FACTEUR, inputType: .image,
    usePrecomputedFlow: false, qualityPrioritization: .normal, revision: .revision1)
else { print("configuration refusée (\(w)×\(h))"); exit(2) }

print("formats de pixels :", config.supportedPixelFormats.map { String(format: "%08x", $0) })
print("état du modèle :", config.configurationModelStatus.rawValue, "(0 = à télécharger, 1 = en cours, 2 = prêt)")

if config.configurationModelStatus != .ready {
    guard telecharger else { print("MODELE_ABSENT"); exit(3) }
    let sem = DispatchSemaphore(value: 0)
    var erreur: Error?
    config.downloadConfigurationModel { e in erreur = e; sem.signal() }
    sem.wait()
    if let erreur { print("téléchargement échoué :", erreur); exit(4) }
}

func tampon(_ attrs: [String: Any], _ largeur: Int, _ hauteur: Int, _ format: OSType) -> CVPixelBuffer {
    var a = attrs
    a[kCVPixelBufferWidthKey as String] = largeur
    a[kCVPixelBufferHeightKey as String] = hauteur
    a[kCVPixelBufferPixelFormatTypeKey as String] = format
    var pb: CVPixelBuffer?
    CVPixelBufferCreate(kCFAllocatorDefault, largeur, hauteur, format, a as CFDictionary, &pb)
    return pb!
}

let format = config.supportedPixelFormats.first!
let entree = tampon(config.sourcePixelBufferAttributes, w, h, format)
let sortie = tampon(config.destinationPixelBufferAttributes, w * FACTEUR, h * FACTEUR, format)

let ctx = CIContext()
let srgb = CGColorSpace(name: CGColorSpace.sRGB)!
ctx.render(src, to: entree, bounds: src.extent, colorSpace: srgb)

let processeur = VTFrameProcessor()
try processeur.startSession(configuration: config)
let t = CMTime(value: 0, timescale: 30)
guard let fSrc = VTFrameProcessorFrame(buffer: entree, presentationTimeStamp: t),
      let fDst = VTFrameProcessorFrame(buffer: sortie, presentationTimeStamp: t),
      let params = VTSuperResolutionScalerParameters(
        sourceFrame: fSrc, previousFrame: nil, previousOutputFrame: nil, opticalFlow: nil,
        submissionMode: .random, destinationFrame: fDst)
else { print("paramètres refusés"); exit(5) }

let sem = DispatchSemaphore(value: 0)
Task {
    do { try await processeur.process(parameters: params) } catch { print("traitement échoué :", error); exit(6) }
    sem.signal()
}
sem.wait()
processeur.endSession()

let resultat = CIImage(cvPixelBuffer: sortie)
try ctx.writePNGRepresentation(of: resultat, to: URL(fileURLWithPath: args[2]), format: .RGBA8, colorSpace: srgb)
print("✅ \(w)×\(h) → \(w * FACTEUR)×\(h * FACTEUR) : \(args[2])")

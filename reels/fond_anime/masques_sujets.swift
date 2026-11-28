// masques_sujets.swift — détoure les sujets (homme, chameau) avec Vision (macOS 14+).
// Usage : swift masques_sujets.swift <image> <dossier_sortie> [préfixe]
// Écrit un PNG en niveaux de gris par sujet détecté : <préfixe>_1.png, <préfixe>_2.png…
// (préfixe par défaut : « sujet »)
import AppKit
import CoreImage
import Vision

let args = CommandLine.arguments
guard args.count >= 3 else { print("usage: masques_sujets.swift <image> <sortie> [préfixe]"); exit(1) }
let prefixe = args.count > 3 ? args[3] : "sujet"
let url = URL(fileURLWithPath: args[1])
let outDir = URL(fileURLWithPath: args[2])

let handler = VNImageRequestHandler(url: url)
let request = VNGenerateForegroundInstanceMaskRequest()
try handler.perform([request])
guard let obs = request.results?.first else { print("aucun sujet"); exit(2) }

let ctx = CIContext()
for idx in obs.allInstances {
    let buf = try obs.generateScaledMaskForImage(forInstances: IndexSet(integer: idx), from: handler)
    let ci = CIImage(cvPixelBuffer: buf)
    let dest = outDir.appendingPathComponent("\(prefixe)_\(idx).png")
    try ctx.writePNGRepresentation(of: ci, to: dest, format: .L8,
                                   colorSpace: CGColorSpace(name: CGColorSpace.linearGray)!)
    print("sujet \(idx) → \(dest.lastPathComponent)")
}
